import path from 'node:path';

export function isArtifactPathAllowed(userData:string,profileId:string,filePath:string){
  const resolved=path.resolve(filePath);
  return ['media','exports'].some(name=>{
    const root=path.resolve(userData,name,profileId);
    const relative=path.relative(root,resolved);
    return relative!==''&&!relative.startsWith('..')&&!path.isAbsolute(relative);
  });
}
