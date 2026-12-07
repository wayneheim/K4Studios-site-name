// Preserve the original host rule. Split into lines only to report violations.
export function bareHostLines(text) {
 const pattern=/https?:\/\/k4studios\.com\b|https:\\\/\\\/k4studios\.com\b/gi;
 if(!pattern.test(text))return [];
 return text.split(/\r?\n/).flatMap((line,index)=>{pattern.lastIndex=0;return pattern.test(line)?[index+1]:[];});
}
