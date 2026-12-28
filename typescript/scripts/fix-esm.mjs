// Completa el build ESM para que el paquete funcione en Node, Deno y Bun:
//  1) añade la extensión .js a los imports relativos de dist/esm (los módulos ES
//     la exigen) y 2) escribe dist/esm/package.json con {"type":"module"} para
//     que Node trate esos .js como módulos ES (los CJS de dist/cjs no cambian).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const esmDir = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "esm");

const fromSpecifier = /(\bfrom\s*)(["'])(\.\.?\/[^"']*)(["'])/g;

function hasExtension(specifier){
    return /\.(js|mjs|cjs|json)$/.test(specifier);
}

function fixFile(path){
    const source = readFileSync(path, "utf8");
    const fixed = source.replace(fromSpecifier, (match, prefix, openQuote, specifier, closeQuote) => {
        if(hasExtension(specifier)){
            return match;
        }
        return prefix + openQuote + specifier + ".js" + closeQuote;
    });
    if(fixed !== source){
        writeFileSync(path, fixed);
    }
}

function walk(dir){
    for(const entry of readdirSync(dir, {withFileTypes: true})){
        const path = join(dir, entry.name);
        if(entry.isDirectory()){
            walk(path);
        }else if(entry.name.endsWith(".js") || entry.name.endsWith(".d.ts")){
            fixFile(path);
        }
    }
}

walk(esmDir);
writeFileSync(join(esmDir, "package.json"), JSON.stringify({type: "module"}, null, 2) + "\n");
console.log("fix-esm: imports relativos con .js y dist/esm/package.json con type=module");
