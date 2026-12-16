# Bitrise — DeployGate Upload Step

For iOS projects already using Bitrise. `YOUR_DEPLOYGATE_API_TOKEN` and `YOUR_DEPLOYGATE_OWNER_NAME` are placeholders: store the project API key and project name in Bitrise Secrets, then put a reference to each secret (a `$` followed by the secret's name) in place of its placeholder. Never put a real token in `bitrise.yml`.

```yaml
# Add after your build step in bitrise.yml
- git::https://github.com/nicnocquee/upload-app-bitrise-step.git@master:
    title: DeployGate Upload
    inputs:
      - api_token: YOUR_DEPLOYGATE_API_TOKEN
      - owner_name: YOUR_DEPLOYGATE_OWNER_NAME
      - file_path: $BITRISE_IPA_PATH
      - message: "Build #$BITRISE_BUILD_NUMBER ($BITRISE_GIT_BRANCH)"
      - distribution_name: "Development"
```

For PR workflow with Bitrise, use a supplementary GitHub Actions workflow for comment management. See `external-ci.md`.
