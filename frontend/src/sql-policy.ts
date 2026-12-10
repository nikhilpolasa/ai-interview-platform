export function validateSelect(query:string){
 if(typeof query!=='string'||!query.trim()||query.length>3000)throw new Error('Use 1–3000 characters.');
 const tokens=query.replace(/--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|\[[^\]]*\]/g,' ');
 if(!/^\s*(SELECT|WITH)\b/i.test(tokens)||/\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|REPLACE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|ANALYZE|BEGIN|COMMIT|ROLLBACK|LOAD_EXTENSION|READFILE|WRITEFILE|RANDOMBLOB|ZEROBLOB)\b/i.test(tokens)||tokens.trim().replace(/;$/,'').includes(';'))throw new Error('Only one read-only SELECT or WITH query is permitted.');
 return query;
}
export function sameRows(actual:unknown[][],expected:unknown[][]){
 const ordered=(rows:unknown[][])=>rows.map(r=>JSON.stringify(r)).sort();
 return JSON.stringify(ordered(actual))===JSON.stringify(ordered(expected));
}
