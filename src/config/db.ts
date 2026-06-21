import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

// Create the connection pool to Supabase's transaction pooler (port 6543)
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false // Required by Supabase connection layers
  }
});

pool.on('connect', () => {
  console.log('Connected to the Supabase PostgreSQL database.');
});

pool.on('error', (err) => {
  console.error('Unexpected Supabase connection error:', err);
  process.exit(-1);
});

export default pool;
