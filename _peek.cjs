const fs = require("node:fs");
const args = process.argv.slice(2);
const pat = new RegExp(args[0], "i");
for (const f of args.slice(1)) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((l, i) => {
    if (pat.test(l)) console.log(f + ":" + (i + 1) + ": " + l.trim());
  });
}
