const {execSync}=require("child_process");

console.log("Seed KPI...");
execSync("node db/seed.js",{stdio:"inherit"});

console.log("Create Owner...");
execSync("node tools/create-owner.js",{stdio:"inherit"});

console.log("=======================");
console.log("SELESAI");
console.log("=======================");