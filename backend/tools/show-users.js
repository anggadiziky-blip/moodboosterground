const db=require("../db");

const users=db.prepare(`
SELECT
id,
name,
email,
role
FROM users
ORDER BY id
`).all();

console.table(users);