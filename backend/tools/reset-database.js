const fs=require("fs");
const path=require("path");

const file=path.join(__dirname,"..","moodboosterground.db");

if(fs.existsSync(file)){

fs.unlinkSync(file);

console.log("Database berhasil dihapus.");

}else{

console.log("Database tidak ditemukan.");

}