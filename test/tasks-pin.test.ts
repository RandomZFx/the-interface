import { afterEach, expect, test, setSystemTime, spyOn } from 'bun:test';
import { house, cleanupTasks } from './fixtures/tasks.ts';
import { userId } from '../server/seed.ts';
import { collectExport } from '../server/export.ts';
import { openWall } from '../server/modules/tasks/pin.ts';

afterEach(cleanupTasks);

test('wall keepalive refreshes expiry without writing audit rows',async()=>{
  const {app,call}=house(),girl=userId('Nora');
  await call('Sam',`/api/m/tasks/people/${girl}/pin`,'POST',{pin:'1234'});
  const opened=await (await call('Nora','/api/panel/m/tasks/open','POST',{user_id:girl,pin:'1234'})).json();
  expect(opened.state).toBe('open');
  const headers={'x-burrow-wall-session':opened.wall_session};
  const before=app.db.query('SELECT * FROM audit_log ORDER BY id').all();
  expect(before.length).toBeGreaterThan(0);
  for(let i=0;i<50;i++)expect((await call('Nora','/api/panel/m/tasks/touch','POST',{},headers)).status).toBe(200);
  const after=app.db.query('SELECT * FROM audit_log ORDER BY id').all();
  expect(after.length).toBe(before.length);
  expect(after).toEqual(before);
});

test('PINs are parent-only hashes, 4 digits, with a ten-second wait after three misses and a real server idle expiry',async()=>{
  const {app,call}=house(),girl=userId('Nora');
  const path=`/api/m/tasks/people/${girl}/pin`;
  expect((await call('Nora',path,'POST',{pin:'1234'})).status).toBe(403);
  expect((await call('Sam',path,'POST',{pin:'123'})).status).toBe(400);
  expect((await call('Sam',path,'POST',{pin:'1234'})).status).toBe(200);
  const hash=(app.db.query('SELECT pin_hash FROM tasks_pins WHERE user_id=?').get(girl) as any).pin_hash;
  expect(hash).toStartWith('$argon2');expect(await Bun.password.verify('1234',hash)).toBe(true);
  const open=async(pin:string)=>await (await call('Sam','/api/panel/m/tasks/open','POST',{user_id:girl,pin})).json();
  expect((await open('9999')).state).toBe('wrong_pin');expect((await open('9999')).state).toBe('wrong_pin');expect(await open('9999')).toEqual({state:'wait',wait_seconds:10});
  expect((await open('1234')).state).toBe('wait');setSystemTime(new Date('2026-10-24T16:00:10Z'));
  const opened=await open('1234');expect(opened.state).toBe('open');expect(opened.parent).toBe(false);
  const headers={'x-burrow-wall-session':opened.wall_session};
  const response=await call('Sam','/api/panel/m/tasks/touch','POST',{},headers);
  expect(response.status).toBe(200);expect(response.headers.getSetCookie()).toEqual([]);
  setSystemTime(new Date('2026-10-24T16:01:09Z'));expect((await call('Sam','/api/panel/m/tasks/touch','POST',{},headers)).status).toBe(200);
  setSystemTime(new Date('2026-10-24T16:02:09Z'));expect((await call('Sam','/api/panel/m/tasks/touch','POST',{},headers)).status).toBe(403);
  const exported=collectExport(app.db).map(f=>f.content??'').join('');
  expect(exported).not.toContain(hash);expect(exported).not.toContain(opened.wall_session);expect(exported).not.toContain('pin_hash');
  const logs=JSON.stringify(app.db.query('SELECT * FROM audit_log').all());expect(logs).not.toContain(hash);expect(logs).not.toContain(opened.wall_session);expect(logs).not.toContain('1234');
});

test('concurrent PIN changes cannot publish the same PIN for a parent and child',async()=>{
  const {call}=house();
  const replies=await Promise.all(['Sam','Eli'].map(name=>call('Sam',`/api/m/tasks/people/${userId(name)}/pin`,'POST',{pin:'4321'})));
  expect(replies.map(r=>r.status).sort()).toEqual([200,400]);
});

test('parent PIN guesses share the three-attempt wait across different girls',async()=>{
  const {call}=house(),parent=userId('Sam'),nora=userId('Nora'),leo=userId('Leo');
  await call('Sam',`/api/m/tasks/people/${parent}/pin`,'POST',{pin:'5678'});
  const open=async(user_id:string,pin:string)=>await (await call('Sam','/api/panel/m/tasks/open','POST',{user_id,pin})).json();
  expect((await open(nora,'9999')).state).toBe('wrong_pin');
  expect((await open(leo,'9999')).state).toBe('wrong_pin');
  expect(await open(nora,'9999')).toEqual({state:'wait',wait_seconds:10});
  expect(await open(leo,'5678')).toEqual({state:'wait',wait_seconds:10});
  setSystemTime(new Date('2026-10-24T16:00:10Z'));
  expect((await open(leo,'5678')).state).toBe('open');
});

test('a known child PIN cannot clear another PIN candidate’s failed-guess budget',async()=>{
  const {call}=house(),parent=userId('Sam'),nora=userId('Nora'),leo=userId('Leo');
  await call('Sam',`/api/m/tasks/people/${parent}/pin`,'POST',{pin:'5678'});
  await call('Sam',`/api/m/tasks/people/${nora}/pin`,'POST',{pin:'1234'});
  const open=async(user_id:string,pin:string)=>await (await call('Sam','/api/panel/m/tasks/open','POST',{user_id,pin})).json();
  expect((await open(nora,'9999')).state).toBe('wrong_pin');
  expect((await open(leo,'9999')).state).toBe('wrong_pin');
  expect((await open(nora,'1234')).state).toBe('open');
  expect((await open(leo,'9999')).state).toBe('wait');
  expect((await open(nora,'5678')).state).toBe('wait');
});

test('a concurrent parent PIN match honours a wait imposed through other girls',async()=>{
  const {app,call}=house(),parent=userId('Sam'),a=userId('Nora'),b=userId('Leo');
  await call('Sam',`/api/m/tasks/people/${parent}/pin`,'POST',{pin:'5678'});
  const releases:((ok:boolean)=>void)[]=[];
  const verify=spyOn(Bun.password,'verify').mockImplementation(()=>new Promise<boolean>(resolve=>releases.push(resolve)));
  try{
    const misses=[openWall(app.db,a,'0000'),openWall(app.db,b,'0001'),openWall(app.db,a,'0002')];
    const success=openWall(app.db,b,'5678');expect(releases).toHaveLength(4);
    releases[0]!(false);releases[1]!(false);releases[2]!(false);await Promise.all(misses);
    releases[3]!(true);expect((await success).state).toBe('wait');
    expect(app.db.query('SELECT * FROM tasks_wall_sessions').all()).toEqual([]);
  }finally{verify.mockRestore();}
});

test('an in-flight successful PIN attempt honours a wait imposed by three completed concurrent misses',async()=>{
  const {app,call}=house(),girl=userId('Eli');
  await call('Sam',`/api/m/tasks/people/${girl}/pin`,'POST',{pin:'1248'});
  const releases:((ok:boolean)=>void)[]=[];
  const verify=spyOn(Bun.password,'verify').mockImplementation(()=>new Promise<boolean>(resolve=>releases.push(resolve)));
  try{
    const misses=[openWall(app.db,girl,'0000'),openWall(app.db,girl,'0001'),openWall(app.db,girl,'0002')];
    const success=openWall(app.db,girl,'1248');expect(releases).toHaveLength(4);
    releases[0]!(false);releases[1]!(false);releases[2]!(false);await Promise.all(misses);
    releases[3]!(true);expect((await success).state).toBe('wait');
    expect(app.db.query('SELECT * FROM tasks_wall_sessions').all()).toEqual([]);
  }finally{verify.mockRestore();}
});
