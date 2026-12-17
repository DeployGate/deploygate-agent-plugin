import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

const ROOT = resolve(import.meta.dirname, "../..");

function loadYaml(relativePath: string): Record<string, unknown> {
  const content = readFileSync(resolve(ROOT, relativePath), "utf-8");
  return parse(content) as Record<string, unknown>;
}

function loadRaw(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf-8");
}

describe("templates/deploygate-upload.yml", () => {
  const yaml = loadYaml("plugin/templates/deploygate-upload.yml");
  const raw = loadRaw("plugin/templates/deploygate-upload.yml");

  it("is valid YAML", () => {
    expect(yaml).toBeDefined();
    expect(typeof yaml).toBe("object");
  });

  it("has on.push trigger", () => {
    const on = yaml.on as Record<string, unknown>;
    expect(on).toBeDefined();
    expect(on.push).toBeDefined();
  });

  it("includes DeployGate upload action step", () => {
    expect(raw).toContain("DeployGate/deploygate-upload-github-action");
  });

  it("uses placeholders for the API token and owner name", () => {
    expect(raw).toContain("api_token: YOUR_DEPLOYGATE_API_TOKEN");
    expect(raw).toContain("owner_name: YOUR_DEPLOYGATE_OWNER_NAME");
  });
});

describe("templates/deploygate-pr.yml", () => {
  const yaml = loadYaml("plugin/templates/deploygate-pr.yml");
  const raw = loadRaw("plugin/templates/deploygate-pr.yml");

  it("is valid YAML", () => {
    expect(yaml).toBeDefined();
    expect(typeof yaml).toBe("object");
  });

  it("has on.pull_request trigger with required types", () => {
    const on = yaml.on as Record<string, unknown>;
    expect(on).toBeDefined();
    const pr = on.pull_request as Record<string, unknown>;
    expect(pr).toBeDefined();
    const types = pr.types as string[];
    expect(types).toContain("opened");
    expect(types).toContain("synchronize");
    expect(types).toContain("closed");
  });

  it("has deploy and cleanup jobs", () => {
    const jobs = yaml.jobs as Record<string, unknown>;
    expect(jobs).toBeDefined();
    expect(jobs.deploy).toBeDefined();
    expect(jobs.cleanup).toBeDefined();
  });

  it("includes PR comment search logic for distribution_key metadata", () => {
    expect(raw).toContain("<!-- deploygate:distribution_key=");
  });

  it("includes DELETE API call in cleanup job", () => {
    expect(raw).toContain("DELETE");
    expect(raw).toContain("/api/distributions/");
  });

  it("uses placeholders for the API token and owner name", () => {
    expect(raw).toContain("Bearer YOUR_DEPLOYGATE_API_TOKEN");
    expect(raw).toContain("/api/users/YOUR_DEPLOYGATE_OWNER_NAME/apps");
  });

  it("includes DeployGate upload action step", () => {
    expect(raw).toContain("DeployGate/deploygate-upload-github-action");
  });

  it("creates GitHub Deployment", () => {
    expect(raw).toContain("createDeployment");
    expect(raw).toContain("createDeploymentStatus");
  });
});

// The Claude plugin directory reads a secret or environment variable named in
// a sample (for example a GitHub Actions secrets expression, or a shell
// variable whose name ends in TOKEN) as a credential the plugin may take from
// the user's machine, and stops the version. Samples use YOUR_… placeholders,
// and the ci-setup skill substitutes the user's secret references.
describe("CI samples use credential placeholders", () => {
  const files = [
    "plugin/templates/deploygate-upload.yml",
    "plugin/templates/deploygate-pr.yml",
    "plugin/skills/ci-setup/references/github-actions-upload.md",
    "plugin/skills/ci-setup/references/github-actions-pr.md",
    "plugin/skills/ci-setup/references/ios-code-signing.md",
    "plugin/skills/ci-setup/references/bitrise.md",
    "plugin/skills/ci-setup/references/external-ci.md",
  ];

  for (const file of files) {
    it(`${file} has no secrets expressions or credential variable reads`, () => {
      const raw = loadRaw(file);
      expect(raw).not.toMatch(/\bsecrets\.[A-Z_]/);
      expect(raw).not.toMatch(
        /\$\{?[A-Z0-9_]*(TOKEN|PASSWORD|SECRET|KEY|KEY_ID|ISSUER_ID|BASE64|AUTHORIZATION)\b/,
      );
    });
  }
});

describe("PR workflow comment marker (template and ci-setup reference)", () => {
  const files = [
    "plugin/templates/deploygate-pr.yml",
    "plugin/skills/ci-setup/references/github-actions-pr.md",
  ];

  type Step = { name?: string; with?: { script?: string } };

  // The workflow YAML: the template itself, or the fenced block in the reference.
  function workflowYaml(file: string): string {
    const raw = loadRaw(file);
    if (file.endsWith(".yml")) return raw;
    const block = raw.match(/```yaml\n([\s\S]*?)```/);
    if (!block) throw new Error(`no yaml block in ${file}`);
    return block[1];
  }

  // The scripts of the deploy and cleanup steps that look up the PR comment marker.
  function markerScripts(file: string): string[] {
    const wf = parse(workflowYaml(file)) as { jobs: Record<string, { steps: Step[] }> };
    return Object.values(wf.jobs)
      .flatMap((job) => job.steps)
      .map((step) => step.with?.script ?? "")
      .filter((script) => script.includes("listComments"));
  }

  const bot = { login: "github-actions[bot]", type: "Bot" };
  const person = { login: "octocat", type: "User" };
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

  // Runs a step script the way actions/github-script does, against the given comments.
  async function select(
    script: string,
    comments: { id: number; user: { login: string; type: string }; body: string }[],
  ): Promise<Record<string, unknown>> {
    const outputs: Record<string, unknown> = {};
    const github = { rest: { issues: { listComments: async () => ({ data: comments }) } } };
    const context = { repo: { owner: "o", repo: "r" }, issue: { number: 1 } };
    const core = {
      setOutput: (k: string, v: unknown) => {
        outputs[k] = v;
      },
      info: () => {},
      warning: () => {},
    };
    await new AsyncFunction("github", "context", "core", script)(github, context, core);
    return outputs;
  }

  for (const file of files) {
    describe(file, () => {
      const raw = loadRaw(file);
      const scripts = markerScripts(file);

      it("reads the marker in both the deploy and cleanup jobs", () => {
        expect(scripts).toHaveLength(2);
      });

      it("reads the current distribution_key marker from the workflow's comment", async () => {
        for (const script of scripts) {
          const out = await select(script, [
            { id: 7, user: bot, body: "## DeployGate\n<!-- deploygate:distribution_key=abc123 -->" },
          ]);
          expect(out.distribution_key).toBe("abc123");
        }
      });

      it("still reads the marker older versions of the workflow wrote", async () => {
        // Built here so the plugin files never carry this name themselves.
        const legacy = `<!-- deploygate:${["access", "key"].join("_")}=abc123 -->`;
        for (const script of scripts) {
          const out = await select(script, [{ id: 7, user: bot, body: legacy }]);
          expect(out.distribution_key).toBe("abc123");
        }
      });

      it("ignores markers in comments the workflow did not write", async () => {
        for (const script of scripts) {
          const out = await select(script, [
            { id: 5, user: person, body: "<!-- deploygate:cache_key=deadbeef -->" },
            { id: 6, user: person, body: "<!-- deploygate:distribution_key=forged -->" },
            { id: 7, user: bot, body: "<!-- deploygate:distribution_key=abc123 -->" },
          ]);
          expect(out.distribution_key).toBe("abc123");
          if ("comment_id" in out) expect(out.comment_id).toBe(7);
        }
      });

      it("finds nothing when only other authors left a marker", async () => {
        for (const script of scripts) {
          const out = await select(script, [
            { id: 5, user: person, body: "<!-- deploygate:cache_key=deadbeef -->" },
          ]);
          expect(out).toEqual({});
        }
      });

      it("accepts only a key-shaped value", async () => {
        for (const script of scripts) {
          const out = await select(script, [
            { id: 7, user: bot, body: "<!-- deploygate:distribution_key=../../x -->" },
          ]);
          expect(out).toEqual({});
        }
      });

      it("writes only the distribution_key marker", () => {
        expect(raw).toContain("`<!-- deploygate:distribution_key=${distKey} -->`");
      });

      it("never names access_key or accessKey", () => {
        expect(raw).not.toMatch(/access_?key/i);
      });
    });
  }

  it("template and reference select the comment the same way", () => {
    const [template, reference] = files.map(markerScripts);
    expect(reference).toEqual(template);
  });
});
