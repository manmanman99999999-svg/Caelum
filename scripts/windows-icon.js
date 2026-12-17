const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require('@resvg/resvg-js');
const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');

// Apply the workbench mark to the unsigned upstream Windows build.
module.exports = function buildWindowsIcon(root, mark) {
  const file = path.join(root, 'Caelum.exe');
  const manifest = path.join(root, 'Caelum.VisualElementsManifest.xml');
  const resources = path.join(root, 'resources/app/resources/win32');
  const svg = fs
    .readFileSync(mark, 'utf8')
    .replace(/^.*?<svg/s, '<svg')
    .replace('viewBox="0 0 32 32"', 'width="40" height="40" viewBox="-4 -4 40 40"')
    .replace(
      /<path/,
      '<rect x="-4" y="-4" width="40" height="40" rx="7" fill="#292929" stroke="none"/><path',
    );
  const png = (width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng();
  const ico = new Data.IconFile();
  ico.icons = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256].map((size) => ({
    planes: 1,
    bitCount: 32,
    data: Data.RawIconItem.from(png(size), size, size, 32),
  }));
  const exe = NtExecutable.from(fs.readFileSync(file));
  const res = NtExecutableResource.from(exe);
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  const group = groups.find((g) => g.id === 1);
  if (!group) throw new Error('Windows application icon missing');
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    group.id,
    group.lang,
    ico.icons.map((i) => i.data),
  );
  const info = Resource.VersionInfo.fromEntries(res.entries)[0];
  for (const lang of info.getAllLanguagesForStringValues()) {
    info.setStringValues(lang, {
      ProductName: 'Caelum IDE',
      FileDescription: 'Caelum IDE',
      InternalName: 'Caelum',
      OriginalFilename: 'Caelum.exe',
    });
  }
  info.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
  fs.writeFileSync(path.join(resources, 'code.ico'), Buffer.from(ico.generate()));
  for (const w of [70, 150]) fs.writeFileSync(path.join(resources, 'code_' + w + 'x' + w + '.png'), png(w));
  fs.writeFileSync(
    manifest,
    fs.readFileSync(manifest, 'utf8').replace('ShortDisplayName="VSCodium"', 'ShortDisplayName="Caelum"'),
  );
};
