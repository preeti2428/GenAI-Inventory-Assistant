import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import test from 'node:test';

test('saved sign-in is limited to its role and current password',async()=>{
  const random=()=>randomBytes(24).toString('hex');
  process.env.TEAM_SESSION_SECRET=random();
  process.env.TEAM_ADMIN_PASSWORD=random();
  process.env.TEAM_PLANNER_PASSWORD=random();
  const {forgetRoles,getTeamSession,login,rememberRole,rememberedRoles,resumeRole,startPublicDemo}=await import('../lib/team-server.mjs');
  const request=(cookie='')=>new Request('https://inventory.example/api/team',{headers:{cookie}});

  const saved=rememberRole('Planner',true);
  assert.match(saved,/Path=\/; HttpOnly; SameSite=Strict; Max-Age=604800; Secure$/);
  assert.ok(!saved.includes(process.env.TEAM_PLANNER_PASSWORD));
  const savedCookie=saved.split(';')[0];
  assert.deepEqual(rememberedRoles(request(savedCookie),true),['Planner']);
  assert.deepEqual(rememberedRoles(request(savedCookie),false),[]);
  assert.deepEqual(rememberedRoles(request(savedCookie.replace('planner','admin')),true),[]);
  assert.equal(resumeRole(request(),'Planner',true),null);
  assert.equal(resumeRole(request(savedCookie),'Admin',true),null);
  const session=resumeRole(request(savedCookie),'Planner',true);
  assert.deepEqual(getTeamSession(request('inventory_team='+session)),{role:'Planner',publicDemo:false});
  assert.equal(getTeamSession(request(savedCookie.replace('inventory_team_saved_planner','inventory_team'))),null);
  assert.equal(resumeRole(request('inventory_team_saved_planner='+session),'Planner',true),null);
  assert.deepEqual(getTeamSession(request('inventory_team='+login('Admin',process.env.TEAM_ADMIN_PASSWORD))),
    {role:'Admin',publicDemo:false});
  assert.ok(forgetRoles(true).every(header=>header.includes('Max-Age=0')));

  process.env.TEAM_PLANNER_PASSWORD=random();
  assert.equal(resumeRole(request(savedCookie),'Planner',true),null);

  process.env.VERCEL='1';
  process.env.TEAM_ENABLED='1';
  process.env.TEAM_DATABASE_URL='postgresql://example.invalid/test';
  process.env.TEAM_VIEWER_PASSWORD=random();
  assert.equal(startPublicDemo('Owner'),null);
  const demo=request('inventory_team='+startPublicDemo('Admin'));
  assert.deepEqual(getTeamSession(demo),{role:'Admin',publicDemo:true});
  process.env.TEAM_PUBLIC_DEMO='0';
  assert.equal(startPublicDemo('Admin'),null);
  assert.equal(getTeamSession(demo),null);
  assert.ok(getTeamSession(request('inventory_team='+session)));
});
