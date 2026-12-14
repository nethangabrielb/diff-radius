# Releasing DiffRadius to npm

The public packages are `@diff-radius/core` and `diff-radius`. The CLI ships the compiled web app. Never publish the workspace root or `@diff-radius/web`.

## Prepare and inspect

1. Confirm the release commit is on `main` with a clean checkout. Confirm you control the npm name `diff-radius` and have publish rights for `@diff-radius/core`. For a first release, create or join the `diff-radius` npm organization. A registry 404 does not reserve a name.
2. Use the same new version in all three package manifests. Check the release notes and README. Published name/version pairs cannot be reused.
3. Use Node.js 24 LTS and pnpm 10. Run from the workspace root in a POSIX shell, stopping on any failure:

```sh
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm test && pnpm build
version=$(node -p 'require("./packages/cli/package.json").version')
artifacts=$(mktemp -d)
pnpm --filter @diff-radius/core pack --pack-destination "$artifacts"
pnpm --filter diff-radius pack --pack-destination "$artifacts"
core="$artifacts/diff-radius-core-$version.tgz"
cli="$artifacts/diff-radius-$version.tgz"
npm publish "$core" --access public --dry-run
npm publish "$cli" --access public --dry-run
```

Use pnpm to pack, not `npm publish` on the source directories: pnpm converts `workspace:*` to an exact core version. Inspect both archives for the README, MIT license and compiled output. Check that the CLI manifest pins the expected core version and that `dist/web` matches `packages/web/dist`.

## Smoke-test the exact archives

Use a temporary consumer with a local override so npm does not have to serve the new core yet. In the same shell:

```sh
cd "$artifacts"
printf '{"private":true,"pnpm":{"overrides":{"@diff-radius/core":"file:./%s"}}}\n' diff-radius-core-*.tgz > package.json
pnpm add --offline ./*.tgz
node --input-type=module -e 'import { CORE_VERSION } from "@diff-radius/core"; console.log(CORE_VERSION)'
"$artifacts/node_modules/.bin/diff-radius" --version
cd /path/to/test-checkout
"$artifacts/node_modules/.bin/diff-radius" --no-open
```

Check both versions. Open the printed URL, review a known change, follow an import, and check the export. Stop with Ctrl+C. If the offline cache is incomplete, populate it before retrying. Do not substitute workspace links.

## Publish only after approval

Sign in interactively with an npm account that has two-factor authentication enabled. Confirm `npm whoami` shows the intended publisher. Use the exact archives you tested. Publish core first, then confirm the version is visible before publishing the CLI:

```sh
cd "$artifacts"
npm login --registry=https://registry.npmjs.org/
npm whoami --registry=https://registry.npmjs.org/
npm publish "$core" --registry=https://registry.npmjs.org/ --access public
npm view "@diff-radius/core@$version" version --registry=https://registry.npmjs.org/
```

Stop if the lookup fails or returns a different version. Otherwise:

```sh
npm publish "$cli" --registry=https://registry.npmjs.org/ --access public
npm view "diff-radius@$version" dependencies --registry=https://registry.npmjs.org/
```

Verify `npx diff-radius@latest --version` in a **different** clean directory without the local override. Check the installed workbench against a Git checkout. Only then create the matching GitHub release and tag with approval.

If the CLI publish fails after core succeeds, check both registry entries before retrying. Retry only the unpublished archive. If an already published artifact needs changes, prepare a new version instead of overwriting it.
