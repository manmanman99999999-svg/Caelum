// Run with a VS Code source root or a verified, unpacked VSCodium Windows distribution.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || '.');
const binary = path.join(root, 'VSCodium.exe');
const app = fs.existsSync(path.join(root, 'resources/app/product.json'))
  ? path.join(root, 'resources/app')
  : root;
if (!fs.existsSync(path.join(app, 'product.json')) || !fs.existsSync(path.join(app, 'extensions')))
  throw Error('Expected a dedicated Code - OSS checkout or unpacked VSCodium build.');
const productFile = path.join(app, 'product.json');
const product = JSON.parse(fs.readFileSync(productFile, 'utf8'));
if (!['Code - OSS', 'VSCodium', 'Caelum'].includes(product.nameShort))
  throw Error('Use a dedicated open source build.');
Object.assign(product, {
  nameShort: 'Caelum',
  nameLong: 'Caelum IDE',
  applicationName: 'caelum-ide',
  dataFolderName: '.caelum-ide',
  sharedDataFolderName: '.caelum-ide-shared',
  win32MutexName: 'caelum-ide',
  win32DirName: 'Caelum IDE',
  win32NameVersion: 'Caelum IDE',
  win32RegValueName: 'Caelum IDE',
  win32AppUserModelId: 'Caelum.IDE',
  urlProtocol: 'caelum-ide',
  darwinBundleIdentifier: 'dev.caelum.ide',
  linuxIconName: 'caelum-ide',
});
delete product.updateUrl;
fs.writeFileSync(productFile, JSON.stringify(product, null, 2) + '\n');
fs.cpSync(path.resolve(__dirname, '../extension'), path.join(app, 'extensions', 'caelum'), {
  recursive: true,
});
if (fs.existsSync(binary)) {
  fs.renameSync(binary, path.join(root, 'Caelum.exe'));
  for (const suffix of ['', '.cmd']) {
    const file = path.join(root, 'bin', 'codium' + suffix);
    const script = fs.readFileSync(file, 'utf8').replaceAll('VSCodium.exe', 'Caelum.exe');
    fs.writeFileSync(path.join(root, 'bin', 'caelum-ide' + suffix), script);
    fs.unlinkSync(file);
  }
  fs.renameSync(
    path.join(root, 'VSCodium.VisualElementsManifest.xml'),
    path.join(root, 'Caelum.VisualElementsManifest.xml'),
  );
}
