import pg from 'pg';

const {Pool}=pg;

export class TeamStorageError extends Error {
  constructor(cause){
    super('The team database is unavailable. Check the server connection and try again.',{cause});
  }
}

export function createPostgresWorkspace(connectionString,initial,publicDemo=false){
  const table=publicDemo?'inventory_team_public_demo':'inventory_team_workspace';
  const pool=new Pool({connectionString,max:2,connectionTimeoutMillis:5000,idleTimeoutMillis:5000});
  pool.on('error',error=>console.error('Team database connection closed:',error.code??'unknown'));

  async function query(client,text,values){
    try{return await client.query(text,values);}
    catch(error){throw new TeamStorageError(error);}
  }

  async function transaction(change){
    const client=await pool.connect().catch(error=>{throw new TeamStorageError(error);});
    let discard;
    try{
      await query(client,'BEGIN');
      const result=await change(client);
      await query(client,'COMMIT');
      return result;
    }catch(error){
      try{await client.query('ROLLBACK');}
      catch(rollbackError){discard=rollbackError;}
      throw error;
    }finally{client.release(discard);}
  }

  let ready;
  function initialize(){
    ready??=transaction(async client=>{
      // Concurrent cold starts must not create the same table simultaneously.
      await query(client,'SELECT pg_advisory_xact_lock(486208172)');
      await query(client,`CREATE TABLE IF NOT EXISTS ${table} (
        id integer PRIMARY KEY CHECK (id=1), state jsonb NOT NULL
      )`);
      const existing=await query(client,`SELECT id FROM ${table} WHERE id=1`);
      if(!existing.rowCount){
        await query(client,`INSERT INTO ${table} (id,state) VALUES (1,$1)`,[JSON.stringify(initial())]);
      }
    }).catch(error=>{ready=undefined;throw error;});
    return ready;
  }

  return {
    async read(){
      await initialize();
      const {rows}=await query(pool,`SELECT state FROM ${table} WHERE id=1`);
      return rows[0].state;
    },
    async change(change){
      await initialize();
      return transaction(async client=>{
        const {rows}=await query(client,`SELECT state FROM ${table} WHERE id=1 FOR UPDATE`);
        const state=rows[0].state;
        const result=change(state);
        await query(client,`UPDATE ${table} SET state=$1 WHERE id=1`,[JSON.stringify(state)]);
        return result;
      });
    },
    close:()=>pool.end()
  };
}
