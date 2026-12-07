import process from 'node:process';

// Set before Vite resolves root .env, which also contains the backend's development mode.
process.env.NODE_ENV = 'production';
const { build } = await import('vite');
await build();
