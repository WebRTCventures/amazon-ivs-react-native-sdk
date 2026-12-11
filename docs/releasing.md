# Releasing

There is one release flow. [Changesets](https://github.com/changesets/changesets) sets the version and
changelog in a pull request, a maintainer tags the merged commit, and the
[Publish workflow](../.github/workflows/publish.yml) puts the tarball on npm. Nothing is published
from a laptop after the first version.

## Steps

1. **Run the [release checklist](release-checklist.md)** on iOS and Android.
2. **Open the version pull request.** On a branch from `main`:

   ```sh
   yarn changeset version
   ```

   This sets `version` in `package.json`, writes the entries to `CHANGELOG.md` and removes the
   changesets it used. Commit the result, open a pull request and merge it like any other.
3. **Tag the merged commit.** Only repository admins can push `v*` tags.

   ```sh
   git checkout main && git pull
   version=$(node -p "require('./package.json').version")
   git tag "v$version"
   git push origin "v$version"
   ```

4. **Approve the deployment.** The tag starts the Publish workflow. Its first job checks that the tag
   matches `package.json` and that the commit is on `main`, then runs lint, typecheck and the tests,
   builds, and packs the tarball. Its second job waits for a reviewer of the `release` environment,
   then publishes that tarball.
5. **Check the result.** `npm view <package name> dist-tags` shows the new version, and the package
   page on npm shows its provenance.

A version with a prerelease part, such as `0.2.0-rc.0`, is published under the `next` dist-tag. Any
other version is published under `latest`.

## Prereleases

Enter prerelease mode before step 2, then follow the steps as usual:

```sh
yarn changeset pre enter rc
yarn changeset version
```

Each later `yarn changeset version` gives the next `-rc.N`. To release the final version, run
`yarn changeset pre exit`, then `yarn changeset version`.

## When the workflow fails

If the cause is outside the repository, such as a setting or an outage, fix it and re-run the failed
job. If the tagged commit is wrong, fix it on `main` and release the next version. Do not move a tag.

## One-time setup

- **GitHub.** A ruleset restricts `v*` tags to repository admins. The `release` environment has
  required reviewers and allows deployments from `v*` tags only. The tag restriction on the
  environment matters: npm trusts the workflow by its file name, so without it a copy of
  `publish.yml` on any branch could publish.
- **npm.** In the package's settings, a trusted publisher for GitHub Actions: this organization and
  repository, workflow `publish.yml`, environment `release`. No `NPM_TOKEN` secret exists and none
  should be added.
- **The first version.** npm sets up a trusted publisher on the package's settings page, so the
  package has to exist first. A maintainer publishes the first version by hand from a clean checkout
  of its tag (`yarn install --immutable`, then `npm publish --access public --tag next`), then adds
  the trusted publisher. The workflow run that this first tag starts cannot publish; reject its
  deployment. A new trusted publisher expires unless a publish uses it within two days.
  Once a publish from CI has worked, set the package's publishing access to "Require two-factor
  authentication and disallow tokens".
