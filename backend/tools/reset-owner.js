const bcrypt = require("bcryptjs");
const db = require("../db");

const email="owner@moodboosterground.com";
const password="owner12345";

const hash=bcrypt.hashSync(password,10);

const owner=db.prepare(
"SELECT * FROM users WHERE role='owner'"
).get();

if(owner){

db.prepare(`
UPDATE users
SET
name=?,
email=?,
password_hash=?
WHERE role='owner'
`).run(
"Owner MoodBooster",
email,
hash
);

console.log("✅ Owner berhasil di-reset");

}else{

db.prepare(`
INSERT INTO users(name,email,password_hash,role)
VALUES(?,?,?,?)
`).run(
"Owner MoodBooster",
email,
hash,
"owner"
);

console.log("✅ Owner berhasil dibuat");
}

console.log("--------------------------------");
console.log("Email :",email);
console.log("Password :",password);