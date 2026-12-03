import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { house, cleanupTasks } from './fixtures/tasks.ts';
import { writeExport } from '../server/export.ts';
import { openDb } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { restore, countOf, contentDifferences } from '../server/restore-drill.ts';
import { exportTasks } from '../server/modules/tasks/restore.ts';
import { restoreTasks } from '../server/modules/tasks/restore.ts';
import { peopleInDb } from '../server/lib/restore.ts';
import { TextNormalization } from '../server/lib/text.ts';
import { userId, seedContent } from '../server/seed.ts';

afterEach(cleanupTasks);

test('restore refuses a missing first-boot marker atomically instead of allowing reseed over edited tasks',async()=>{
  const {app,call}=house();
  await call('Sam','/api/m/tasks/tasks/task_seed_bed','PATCH',{name:'Keep my edited bed task'});
  const original=exportTasks(app.db),broken=original.map(f=>f.path==='tasks/state.json'?{...f,content:'[]\n'}:f);
  expect(()=>restoreTasks(app.db,broken,peopleInDb(app.db),new TextNormalization())).toThrow('tasks/state.json');
  expect(exportTasks(app.db)).toEqual(original);
});
