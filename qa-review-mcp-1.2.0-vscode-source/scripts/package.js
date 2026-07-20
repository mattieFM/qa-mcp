"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const stage = path.join(root, ".vsix-stage");
const extensionRoot = path.join(stage, "extension");
const outDir = path.dirname(root);
const vsix = path.join(outDir, `${pkg.name}-${pkg.version}.vsix`);
const source = path.join(outDir, `${pkg.name}-${pkg.version}-vscode-source.zip`);
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(extensionRoot, { recursive: true });
for (const rel of ["package.json","extension.js","README.md","CHANGELOG.md","LICENSE","lib","templates","server","media"]) {
  fs.cpSync(path.join(root, rel), path.join(extensionRoot, rel), { recursive: true, dereference: true });
}
fs.writeFileSync(path.join(stage, "extension.vsixmanifest"), manifest(pkg));
fs.writeFileSync(path.join(stage, "[Content_Types].xml"), contentTypes(stage));
const py = String.raw`
import os, sys, zipfile
mode, root, output = sys.argv[1:]
with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for base, dirs, files in os.walk(root):
        skipped={'.git','.vsix-stage'}
        if mode=='source': skipped.add('node_modules')
        dirs[:] = sorted(d for d in dirs if d not in skipped)
        for name in sorted(files):
            if name in {'.DS_Store'}: continue
            full=os.path.join(base,name)
            arc=os.path.relpath(full, root).replace(os.sep,'/')
            z.write(full,arc)
`;
for (const [mode, input, output] of [["vsix",stage,vsix],["source",root,source]]) {
  fs.rmSync(output,{force:true});
  const r=spawnSync("python3",["-c",py,mode,input,output],{stdio:"inherit"});
  if (r.status!==0) process.exit(r.status??1);
}
fs.rmSync(stage,{recursive:true,force:true});
console.log(vsix); console.log(source);
function x(v){return String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\"/g,"&quot;").replace(/'/g,"&apos;");}
function manifest(p){return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${x(p.name)}" Version="${x(p.version)}" Publisher="${x(p.publisher)}" />
    <DisplayName>${x(p.displayName)}</DisplayName>
    <Description xml:space="preserve">${x(p.description)}</Description>
    <Tags>${x((p.keywords||[]).join(","))}</Tags>
    <Categories>Other</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${x(p.engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/icon.png" Addressable="true" />
  </Assets>
</PackageManifest>\n`;}
function contentTypes(stageRoot){
  const mime = {
    cjs:"application/javascript", css:"text/css", gif:"image/gif", html:"text/html",
    ico:"image/x-icon", jpeg:"image/jpeg", jpg:"image/jpeg", js:"application/javascript",
    json:"application/json", map:"application/json", md:"text/markdown", mjs:"application/javascript",
    node:"application/octet-stream", pem:"application/x-pem-file", png:"image/png",
    svg:"image/svg+xml", toml:"text/plain", ts:"text/plain", txt:"text/plain",
    wasm:"application/wasm", xml:"text/xml", yaml:"text/yaml", yml:"text/yaml",
    vsixmanifest:"text/xml"
  };
  const extensions = new Set(["vsixmanifest"]);
  const overrides = [];
  const walk = directory => {
    for (const entry of fs.readdirSync(directory,{withFileTypes:true})) {
      const full=path.join(directory,entry.name);
      if(entry.isDirectory()) walk(full);
      else {
        const ext=path.extname(entry.name).slice(1).toLowerCase();
        if(ext) extensions.add(ext);
        else overrides.push('/'+path.relative(stageRoot,full).split(path.sep).join('/'));
      }
    }
  };
  walk(stageRoot);
  const defaults=[...extensions].sort().map(ext=>`  <Default Extension="${x(ext)}" ContentType="${x(mime[ext]||"application/octet-stream")}" />`);
  const explicit=overrides.sort().map(part=>`  <Override PartName="${x(part)}" ContentType="application/octet-stream" />`);
  return `<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n${[...defaults,...explicit].join("\n")}\n</Types>\n`;
}
