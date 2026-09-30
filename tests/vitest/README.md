# vitest suites (src/**/*.test.tsx)

Component and hook tests for the dialer: the wrap-up timer on the ended
screen, the campaign workspace's unload handler, the header duty clock's
guard. They render React under jsdom and drive timers with vitest's fake
clock, which the plain `node --test` scripts in this directory cannot do.

The runner is not in package.json. It lives in a directory beside the
checkout and is linked into node_modules, so the app's own dependencies are
untouched:

    # once, beside the checkout (here /root/mcm-patches-10sep/web-tests-w2)
    mkdir -p ../tools && cd ../tools
    printf '{ "name": "vitest-tools", "private": true }\n' > package.json
    npm install --no-audit --no-fund vitest@3.2.7 jsdom@26 \
      @testing-library/react@16.3.0 @testing-library/dom@10
    # npm also installs its own react + react-dom as peers: replace them with
    # the app's, or every hook call fails with two React copies
    rm -rf node_modules/react node_modules/react-dom
    ln -s <checkout>/node_modules/react node_modules/react
    ln -s <checkout>/node_modules/react-dom node_modules/react-dom
    cd <checkout>
    for p in vitest jsdom @testing-library @vitest; do
      ln -s ../../tools/node_modules/$p node_modules/$p
    done

    # then
    ../tools/node_modules/.bin/vitest run

Node 18 runs vitest 3.2 (vitest 4 needs Node 20). In a worktree whose
node_modules is a directory of links to the main checkout's packages (one
`ln -s` per package, not one link for the whole directory - vite writes its
temporary config bundle into node_modules/.vite-temp and must not land in
the shared tree), the same commands apply.

The files under src are excluded from tsconfig.app.json like the .test.ts
ones, so `tsc -p tsconfig.app.json` never sees them; eslint reads them
through tsconfig.node.json (which lists vitest.config.ts). This directory is
in eslint's ignore list, as it has always been.
