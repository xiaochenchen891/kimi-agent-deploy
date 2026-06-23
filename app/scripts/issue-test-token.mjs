import { SignJWT } from 'jose';

const payload = {
  id: 8,
  role: 'user',
  email: 'testuser@example.com',
  name: '测试用户',
  clientId: process.env.APP_ID || 'demo_app_id_123456',
};

const secret = new TextEncoder().encode(process.env.APP_SECRET || 'demo_app_secret_123456');
const token = await new SignJWT(payload)
  .setProtectedHeader({ alg: 'HS256' })
  .setIssuedAt()
  .setExpirationTime('1 year')
  .sign(secret);

console.log(token);
