const db=require("../db");

db.prepare("DELETE FROM users").run();

console.log("Semua user berhasil dihapus.");