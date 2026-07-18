const bcrypt = require("bcryptjs");
const db = require("../db");

const owners = [
  {
    name: "Owner 1",
    email: "owner1@moodboosterground.com",
    password: "owner12345"
  },
  {
    name: "Owner 2",
    email: "owner2@moodboosterground.com",
    password: "owner12345"
  },
  {
    name: "Owner 3",
    email: "owner3@moodboosterground.com",
    password: "owner12345"
  }
];

owners.forEach(owner => {

    const exist = db.prepare(
        "SELECT id FROM users WHERE email=?"
    ).get(owner.email);

    if(exist){
        console.log(`${owner.email} sudah ada.`);
        return;
    }

    const hash = bcrypt.hashSync(owner.password,10);

    db.prepare(`
    INSERT INTO users(name,email,password_hash,role)
    VALUES(?,?,?,?)
    `).run(
        owner.name,
        owner.email,
        hash,
        "owner"
    );

    console.log(`${owner.email} berhasil dibuat.`);
});

console.log("====================================");
console.log("3 akun Owner siap digunakan.");
console.log("Password semua owner : owner12345");
console.log("====================================");