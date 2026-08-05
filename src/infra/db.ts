import pg from 'pg'

export type Db = pg.Pool

let pool: pg.Pool | undefined

export function db(): Db {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) throw new Error('DATABASE_URL이 없다')
    pool = new pg.Pool({ connectionString })
  }
  return pool
}

export async function closeDb(): Promise<void> {
  await pool?.end()
  pool = undefined
}
