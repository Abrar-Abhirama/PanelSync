// Usage: node createAdmin.js <username> <password>   (creates the user or makes it admin + resets password)
import bcrypt from 'bcryptjs';
import prisma from './prismaClient.js';

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 8) {
    console.error('Usage: node createAdmin.js <username> <password (min 8 chars)>');
    process.exit(1);
}
const hash = await bcrypt.hash(password, 10);
await prisma.user.upsert({
    where: { username },
    update: { password: hash, role: 'ADMIN' },
    create: { username, password: hash, role: 'ADMIN' },
});
console.log(`Admin "${username}" is ready.`);
await prisma.$disconnect();
