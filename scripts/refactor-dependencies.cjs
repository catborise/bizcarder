const fs = require('node:fs');
const path = require('node:path');

const boundaries = [
    {
        from: /^backend\//,
        to: /^frontend\//,
        reason: 'backend and frontend communicate through HTTP',
    },
    {
        from: /^frontend\/src\//,
        to: /^backend\//,
        reason: 'backend and frontend communicate through HTTP',
    },
    {
        from: /^backend\/(?:agenda|cards|models|policies|utils)\//,
        to: /^backend\/(?:(?:routes|controllers|middleware)\/|(?:app|server|startServer)\.js$)/,
        reason: 'domain and persistence modules must not depend on HTTP delivery',
    },
    {
        from: /^backend\/(?:controllers|middleware)\//,
        to: /^backend\/routes\//,
        reason: 'routes compose controllers and middleware',
    },
    {
        from: /^backend\/models\//,
        to: /^backend\/(?!config\/|models\/)/,
        reason: 'models depend on models and configuration',
    },
    {
        from: /^frontend\/src\/(?:api|utils)\//,
        to: /^frontend\/src\/(?:app|components|context|hooks)\//,
        reason: 'API clients and utilities are independent of React application layers',
    },
    {
        from: /^frontend\/src\/(?:context|hooks)\//,
        to: /^frontend\/src\/(?:app|components)\//,
        reason: 'UI components and app wiring consume hooks and context',
    },
    {
        from: /^frontend\/src\/components\//,
        to: /^frontend\/src\/app\//,
        reason: 'app wiring composes UI components',
    },
];

function checkDependencies(modules, root) {
    const graph = new Map(modules.map(({ file, local }) => [file, local]));
    const violations = [];

    for (const [file, dependencies] of graph) {
        for (const dependency of dependencies) {
            if (!fs.statSync(path.join(root, dependency), { throwIfNoEntry: false })?.isFile()) {
                violations.push(`Unresolved local import: ${file} -> ${dependency}`);
                continue;
            }
            const rule = boundaries.find(({ from, to }) => from.test(file) && to.test(dependency));
            if (rule) violations.push(`Invalid dependency: ${file} -> ${dependency} (${rule.reason})`);
        }
    }

    const visited = new Set();
    const inProgress = new Set();
    const chain = [];

    function visit(file) {
        if (inProgress.has(file)) {
            const cycle = [...chain.slice(chain.indexOf(file)), file];
            violations.push(`Circular dependency: ${cycle.join(' -> ')}`);
            return;
        }
        if (visited.has(file)) return;
        inProgress.add(file);
        chain.push(file);
        for (const dependency of graph.get(file)) {
            if (graph.has(dependency)) visit(dependency);
        }
        chain.pop();
        inProgress.delete(file);
        visited.add(file);
    }

    for (const file of graph.keys()) visit(file);

    if (violations.length) throw new Error(violations.join('\n'));
}

module.exports = { checkDependencies };
