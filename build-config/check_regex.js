const fs = require('fs');
const content = fs.readFileSync('../src/components/HealthReportView/index.tsx', 'utf8');
const lines = content.split('\n');

let inRegex = false;
let regexStart = 0;
let inString = null;
let inTemplate = false;
let escaped = false;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  for (let j = 0; j < line.length; j++) {
    const c = line[j];
    
    if (escaped) {
      escaped = false;
      continue;
    }
    
    if (c === '\\') {
      escaped = true;
      continue;
    }
    
    if (inTemplate) {
      if (c === '`') {
        inTemplate = false;
      }
      continue;
    }
    
    if (inString) {
      if (c === inString) {
        inString = null;
      }
      continue;
    }
    
    if (c === '`') {
      inTemplate = true;
      continue;
    }
    
    if (c === '"' || c === "'") {
      inString = c;
      continue;
    }
    
    if (!inRegex && c === '/' && j > 0 && !['<', '=', ':', ',', '(', ' ', '\t', '\n'].includes(line[j-1])) {
      inRegex = true;
      regexStart = i + 1;
    } else if (inRegex && c === '/') {
      inRegex = false;
    }
  }
  
  if (inRegex && i > regexStart + 10) {
    console.log('Unterminated regex starting at line:', regexStart);
    console.log('Current line:', i + 1);
    console.log('Lines:');
    lines.slice(regexStart - 1, Math.min(regexStart + 10, lines.length)).forEach((l, idx) => {
      console.log((regexStart + idx) + ': ' + l);
    });
    process.exit(1);
  }
}

console.log('No unterminated regex found');
