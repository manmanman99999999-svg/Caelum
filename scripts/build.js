// Usage: npm install && npm run build -- <dedicated Code - OSS tree or unpacked Windows x64 runtime>
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const esbuild = require('esbuild');
const base = path.resolve(__dirname, '..');
const native = path.join(base, 'workbench');
const extension = path.join(base, 'extension');
const read = (file) => fs.readFileSync(file, 'utf8');
const write = (file, data) => fs.writeFileSync(file, data);
if (!process.argv[2]) throw Error('Pass the target directory.');
const root = path.resolve(process.argv[2]);
const app = fs.existsSync(path.join(root, 'resources/app/product.json'))
  ? path.join(root, 'resources/app')
  : root;
const prebuilt = app !== root;
const workspace = path.join(app, prebuilt ? 'out' : 'src', 'vs/workbench');
const productFile = path.join(app, 'product.json');
const product = JSON.parse(read(productFile));
const entry = path.join(workspace, 'workbench.desktop.main.ts');
const digest = (data) => createHash('sha256').update(data).digest('base64').replace(/=+$/, '');
const stamp = '\n/* Caelum desktop contribution */\n';
const runtime = [];
const nativeSource = read(path.join(native, 'caelum.contribution.ts'));
if (prebuilt) {
  for (const [type, hash] of [
    ['js', 'jYQDKjKd43gobEixUkoSbrCAuWtF71zzAMYvhYhKH9U'],
    ['css', 'kWPDr7xZ0puPiVs+NF16PcQsCW1WTTbTEyQhUbZfW50'],
  ]) {
    const key = 'vs/workbench/workbench.desktop.main.' + type;
    const file = path.join(app, 'out', key);
    // Pin initial geometry without replacing user-resized panes or saved preferences.
    const defaults = [
      ['default:"welcomePage",description:d(26212,null)', 'default:"none",description:d(26212,null)'],
      [
        'ln.SIDEBAR_SIZE,Math.min(300,e.mainContainerDimension.width/4)',
        'ln.SIDEBAR_SIZE,ln.SIDEBAR_SIZE.defaultValue',
      ],
      [
        'ln.AUXILIARYBAR_SIZE,Math.min(300,e.mainContainerDimension.width/4)',
        'ln.AUXILIARYBAR_SIZE,ln.AUXILIARYBAR_SIZE.defaultValue',
      ],
      [
        'ln.SIDEBAR_SIZE.defaultValue=Math.min(300,r.width/4)',
        'ln.SIDEBAR_SIZE.defaultValue=Math.round(Math.min(270,r.width*0.165))',
      ],
      [
        'ln.AUXILIARYBAR_SIZE.defaultValue=i?Math.max(300,r.width/2):Math.min(300,r.width/4)',
        'ln.AUXILIARYBAR_SIZE.defaultValue=i?Math.max(300,r.width/2):Math.round(Math.max(260,Math.min(440,r.width*0.265)))',
      ],
    ];
    const original = defaults.reduce((src, [from, to]) => src.replace(to, from), read(file).split(stamp)[0]);
    if (digest(original) !== hash)
      throw Error('Runtime mismatch. Expected VSCodium Windows x64 1.143.17232.');
    // Compile against the same service identifiers exposed in the pinned workbench module.
    let extra;
    if (type === 'js') {
      const code = nativeSource.slice(nativeSource.indexOf('const widgets ='));
      const result = esbuild.transformSync(code, { loader: 'ts', target: 'es2022', format: 'iife' });
      extra =
        '((CommandsRegistry, ICodeEditorService, ICommandService) => {\n' +
        result.code +
        '\n})(Ke, Ii, ye);\n';
    } else extra = read(path.join(native, 'caelum.css'));
    runtime.push({
      file,
      key,
      content: defaults.reduce((src, [from, to]) => src.replace(from, to), original) + stamp + extra,
    });
  }
} else if (!fs.existsSync(entry)) throw Error('Missing VS Code workbench source.');
require('./integrate');
const dest = path.join(app, 'extensions', 'caelum');
const lib = path.join(dest, 'lib');
fs.mkdirSync(lib, { recursive: true });
for (const pkg of ['marked', 'dompurify', 'diff']) {
  const pkgRoot = path.join(
    require.resolve.paths(pkg).find((dir) => fs.existsSync(path.join(dir, pkg, 'package.json'))),
    pkg,
  );
  fs.copyFileSync(path.join(pkgRoot, 'LICENSE'), path.join(lib, pkg + '.LICENSE'));
}
esbuild.buildSync({
  nodePaths: require.resolve.paths('marked'),
  stdin: {
    contents:
      "const {marked}=require('marked'); const purifier=require('dompurify'); window.renderAnswer=text=>purifier.sanitize(marked.parse(text,{breaks:true}),{ALLOWED_TAGS:['p','strong','em','ul','ol','li','pre','code','h1','h2','h3','h4','br','hr','blockquote','table','thead','tbody','th','td','del'],ALLOWED_ATTR:[]})",
    resolveDir: base,
  },
  bundle: true,
  platform: 'browser',
  outfile: path.join(lib, 'markdown.js'),
});
esbuild.buildSync({
  entryPoints: [require.resolve('diff')],
  platform: 'node',
  format: 'cjs',
  bundle: true,
  outfile: path.join(lib, 'diff.js'),
});
if (prebuilt) {
  const branded = JSON.parse(read(productFile));
  require('./windows-icon')(root, path.join(extension, 'mark.svg'));
  fs.copyFileSync(path.join(base, '快速开始.txt'), path.join(root, '快速开始.txt'));
  for (const { file, key, content } of runtime) {
    write(file, content);
    branded.checksums[key] = digest(content);
  }
  fs.copyFileSync(path.join(extension, 'mark.svg'), path.join(workspace, 'caelum.svg'));
  write(productFile, JSON.stringify(branded, null, 2) + '\n');
} else {
  const dir = path.join(workspace, 'contrib/caelum/browser');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['caelum.css', 'caelum.contribution.ts'])
    fs.copyFileSync(path.join(native, f), path.join(dir, f));
  fs.copyFileSync(path.join(extension, 'mark.svg'), path.join(dir, 'caelum.svg'));
  const hook = "import './contrib/caelum/browser/caelum.contribution.js';";
  if (!read(entry).includes(hook)) fs.appendFileSync(entry, '\n' + hook + '\n');
}
const themeFile = path.join(app, 'extensions/theme-defaults/themes/dark_modern.json');
const theme = JSON.parse(read(themeFile));
Object.assign(theme.colors, JSON.parse(read(path.join(native, 'graphite.json'))));
write(themeFile, JSON.stringify(theme, null, 2));
console.log('Built Caelum desktop and Agent:', app);
