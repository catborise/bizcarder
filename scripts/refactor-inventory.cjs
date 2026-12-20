#!/usr/bin/env node
// Static inspection only: never imports server.js or opens a database connection.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { checkDependencies } = require('./refactor-dependencies.cjs');
const requireBackend = createRequire(path.resolve(__dirname, '../backend/package.json'));
const { parse } = requireBackend('espree');
const root = path.resolve(__dirname, '..');
const dependenciesOnly = process.argv.includes('--check-dependencies');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const walk = (node, visit) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.type === 'string') visit(node);
    for (const [key, value] of Object.entries(node)) {
        if (['loc', 'range', 'tokens', 'comments'].includes(key)) continue;
        if (Array.isArray(value)) value.forEach((child) => walk(child, visit));
        else if (value && typeof value === 'object') walk(value, visit);
    }
};
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root })
    .toString()
    .split('\0')
    .filter(Boolean);
const runtimeFiles = [...new Set(files)]
    .filter(
        (file) =>
            /^(backend\/|frontend\/src\/)/.test(file) &&
            /\.(?:[cm]?js|jsx)$/.test(file) &&
            !file.includes('/__tests__/') &&
            !['backend/.eslintrc.cjs', 'backend/jest.config.js'].includes(file) &&
            !file.startsWith('backend/scripts/') &&
            !file.startsWith('backend/migrations/') &&
            !file.startsWith('backend/seeders/') &&
            fs.existsSync(path.join(root, file)),
    )
    .sort();
const parsed = new Map(
    runtimeFiles.map((file) => {
        const source = read(file);
        const ast = parse(source, {
            ecmaVersion: 'latest',
            sourceType: 'module',
            ecmaFeatures: { jsx: true },
            range: true,
            loc: true,
        });
        return [file, { source, ast }];
    }),
);
const property = (object, key) => object?.properties?.find((p) => (p.key?.name || p.key?.value) === key)?.value;
const literal = (node) => (node?.type === 'Literal' ? node.value : undefined);
const snippet = (file, node) =>
    node
        ? parsed
              .get(file)
              .source.slice(...node.range)
              .replace(/\s+/g, ' ')
        : '';
const resolveLocal = (from, request) => {
    const localRequest = from.startsWith('frontend/src/') ? request.split(/[?#]/, 1)[0] : request;
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), localRequest));
    const extensions = ['js', 'jsx', 'json', 'mjs', 'cjs'];
    return (
        [
            base,
            ...extensions.map((extension) => `${base}.${extension}`),
            ...extensions.map((extension) => `${base}/index.${extension}`),
        ].find((candidate) => fs.statSync(path.join(root, candidate), { throwIfNoEntry: false })?.isFile()) || base
    );
};
const importSource = (node) =>
    node?.type === 'TemplateLiteral' && node.expressions.length === 0 ? node.quasis[0].value.cooked : literal(node);
const requirePath = (node) =>
    node?.type === 'CallExpression' && node.callee?.name === 'require' ? importSource(node.arguments[0]) : undefined;
const describe = (file, node) => {
    if (['ArrowFunctionExpression', 'FunctionExpression'].includes(node.type)) return 'inline handler';
    return snippet(file, node);
};
const modules = [],
    bindings = new Map(),
    models = [],
    associations = [],
    routes = [],
    mounts = [];
for (const [file, { ast }] of parsed) {
    const local = new Set(),
        external = new Set(),
        names = new Map();
    const dependency = (request) => {
        if (typeof request !== 'string') return;
        if (request.startsWith('.')) local.add(resolveLocal(file, request));
        else external.add(request);
    };
    walk(ast, (node) => {
        if (!dependenciesOnly && node.type === 'VariableDeclarator' && node.id.type === 'Identifier') {
            const request = requirePath(node.init);
            if (request?.startsWith('.')) names.set(node.id.name, resolveLocal(file, request));
        }
        if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type))
            dependency(literal(node.source));
        if (node.type === 'ImportExpression') dependency(importSource(node.source));
        dependency(requirePath(node));
        if (dependenciesOnly || node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return;
        const receiver = node.callee.object.name;
        const method = node.callee.property.name;
        if (receiver === 'sequelize' && method === 'define') {
            const name = literal(node.arguments[0]);
            models.push({
                name,
                file,
                line: node.loc.start.line,
                fields: (node.arguments[1]?.properties || []).map((p) => ({
                    name: p.key.name || p.key.value,
                    type: snippet(file, property(p.value, 'type')),
                    allowNull: literal(property(p.value, 'allowNull')) ?? true,
                    primaryKey: literal(property(p.value, 'primaryKey')) ?? false,
                    references: property(p.value, 'references')
                        ? {
                              model: literal(property(property(p.value, 'references'), 'model')),
                              key: literal(property(property(p.value, 'references'), 'key')),
                          }
                        : null,
                })),
            });
        }
        if (['belongsTo', 'hasMany', 'belongsToMany'].includes(method)) {
            associations.push({
                from: receiver,
                kind: method,
                to: snippet(file, node.arguments[0]),
                options: snippet(file, node.arguments[1]),
                file,
                line: node.loc.start.line,
            });
        }
        if (
            ['app', 'router'].includes(receiver) &&
            ['get', 'post', 'put', 'patch', 'delete'].includes(method) &&
            typeof literal(node.arguments[0]) === 'string'
        ) {
            // app.get('setting') is not a route; all actual handlers have another argument.
            if (node.arguments.length > 1)
                routes.push({
                    method: method.toUpperCase(),
                    path: literal(node.arguments[0]),
                    file,
                    line: node.loc.start.line,
                    handlers: node.arguments.slice(1).map((arg) => describe(file, arg)),
                });
        }
    });
    bindings.set(file, names);
    modules.push({ file, local: [...local].sort(), external: [...external].sort() });
}
const appFile = 'backend/app.js';
walk(dependenciesOnly ? null : parsed.get(appFile).ast, (node) => {
    if (node.type !== 'CallExpression' || node.callee?.object?.name !== 'app' || node.callee?.property?.name !== 'use')
        return;
    const prefix = typeof literal(node.arguments[0]) === 'string' ? literal(node.arguments[0]) : '';
    for (const arg of node.arguments) {
        const request = requirePath(arg);
        const file = request?.startsWith('.') ? resolveLocal(appFile, request) : bindings.get(appFile).get(arg.name);
        if (file?.startsWith('backend/routes/')) mounts.push({ prefix, file, line: node.loc.start.line });
    }
});
const api = routes
    .flatMap((route) => {
        const prefixes =
            route.file === appFile ? [{ prefix: '' }] : mounts.filter((mount) => mount.file === route.file);
        if (!prefixes.length) throw new Error(`Unresolved route mount: ${route.file}`);
        return prefixes.map(({ prefix }) => ({
            ...route,
            path: `${prefix}${route.path === '/' && prefix ? '' : route.path}` || '/',
        }));
    })
    .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
const inventory = {
    schemaVersion: 1,
    scope: 'Static runtime JavaScript/JSX imports, literal Express routes and Sequelize model declarations; middleware policies are documented separately.',
    api,
    models,
    associations,
    modules,
    implicitTables: ['Sessions (connect-session-sequelize; created through sessionStore.sync())'],
};
const link = (file, line) => `[${file}:${line}](../../${file}#L${line})`;
const markdown =
    `# API ve model envanteri\n\nBu dosya \`node scripts/refactor-inventory.cjs\` ile üretilir. Erişim kuralları için [erişim matrisi](ACCESS_MATRIX.md), modül sınırları için [mimari harita](ARCHITECTURE.md) kullanılmalıdır.\n\n` +
    `## HTTP uçları (${api.length})\n\nGenel session/CSRF/rate-limit katmanları bu tabloya handler olarak yazılmaz. Branding statik dosyaları Express route tablosunun dışındadır. URL ve middleware sırası için kaynak dosyalar esas alınır.\n\n| Metot | Yol | Handler zinciri | Kaynak |\n| --- | --- | --- | --- |\n` +
    api
        .map(
            (r) =>
                `| ${r.method} | \`${r.path}\` | ${r.handlers.map((h) => `\`${h.replaceAll('|', '\\|')}\``).join(' → ')} | ${link(r.file, r.line)} |`,
        )
        .join('\n') +
    `\n\n## Modeller (${models.length})\n\nTür, nullable ve foreign-key ayrıntıları [inventory.json](inventory.json) içindedir. \`Sessions\` uygulama modellerinin dışındaki session-store tablosudur.\n\n| Model | Alanlar | Kaynak |\n| --- | --- | --- |\n` +
    models
        .map((m) => `| ${m.name} | ${m.fields.map((f) => `\`${f.name}\``).join(', ')} | ${link(m.file, m.line)} |`)
        .join('\n') +
    `\n\n## ORM ilişkileri (${associations.length})\n\n| Kaynak | İlişki | Hedef | Seçenekler |\n| --- | --- | --- | --- |\n` +
    associations
        .map((a) => `| ${a.from} | ${a.kind} | ${a.to} | \`${a.options.replaceAll('|', '\\|')}\` |`)
        .join('\n') +
    '\n';
async function writeInventory() {
    const prettier = require('prettier');
    const check = process.argv.includes('--check');
    for (const [name, content] of [
        ['inventory.json', JSON.stringify(inventory)],
        ['API_AND_MODELS.md', markdown],
    ]) {
        const target = path.join(root, 'docs/refactor', name);
        const config = await prettier.resolveConfig(target);
        const formatted = await prettier.format(content, { ...config, filepath: target });
        if (check) {
            if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== formatted) {
                throw new Error(`Stale inventory: ${name}`);
            }
        } else {
            fs.writeFileSync(target, formatted);
        }
    }
    process.stdout.write(
        `Inventory ${check ? 'verified' : 'written'}: ${api.length} endpoints, ${models.length} models, ${modules.length} modules.\n`,
    );
}

async function main() {
    if (dependenciesOnly) {
        checkDependencies(modules, root);
        console.log(`Module dependencies verified: ${modules.length} modules.`);
        return;
    }
    await writeInventory();
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
