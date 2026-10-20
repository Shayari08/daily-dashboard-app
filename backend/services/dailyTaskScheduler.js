// Opt-in scheduled auto-generation of daily tasks.
//
// Off by default — set AUTO_GENERATE_DAILY_TASKS=true to enable. When on, it
// runs generateAndSaveTasksForUser (the exact same logic behind the manual
// "Generate Tasks for Me" button) once per day, per onboarded user, around
// AUTO_GENERATE_HOUR (server local time, default 7 = 7am).
//
// Skips any user who already has at least one task created today — whether
// from a manual click or a previous auto-run — so this only ever fills in a
// blank day, never piles on top of what you did yourself.

const pool = require('../config/db');
const { generateAndSaveTasksForUser } = require('../routes/tasks-enhanced');

const ENABLED = process.env.AUTO_GENERATE_DAILY_TASKS === 'true';
const TARGET_HOUR = parseInt(process.env.AUTO_GENERATE_HOUR || '7', 10);
const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 min — enough granularity to catch the target hour reliably

let lastRunDate = null;

async function runDailyGenerationForAllUsers() {
  const today = new Date().toISOString().split('T')[0];
  if (lastRunDate === today) return; // already ran today, don't re-check every 30 min for nothing

  const usersResult = await pool.query(
    `SELECT id FROM users WHERE onboarding_completed = true`
  );

  for (const { id: userId } of usersResult.rows) {
    try {
      const existing = await pool.query(
        `SELECT 1 FROM tasks
         WHERE user_id = $1 AND deleted_at IS NULL AND created_at >= CURRENT_DATE
         LIMIT 1`,
        [userId]
      );
      if (existing.rowCount > 0) {
        continue; // already has tasks today — leave it alone
      }

      const result = await generateAndSaveTasksForUser(userId);
      console.log(`✓ [auto] Generated ${result.count} task(s) for user ${userId}`);
    } catch (err) {
      console.error(`✗ [auto] Task generation failed for user ${userId}:`, err.message);
    }
  }

  lastRunDate = today;
}

function startDailyTaskScheduler() {
  if (!ENABLED) {
    console.log('Auto daily task generation is off (set AUTO_GENERATE_DAILY_TASKS=true to enable)');
    return;
  }

  console.log(`✓ Auto daily task generation enabled — runs once per day around hour ${TARGET_HOUR} (server local time)`);

  setInterval(() => {
    const hour = new Date().getHours();
    if (hour === TARGET_HOUR) {
      runDailyGenerationForAllUsers().catch(err =>
        console.error('Daily task scheduler error:', err.message)
      );
    }
  }, CHECK_INTERVAL_MS);
}

module.exports = { startDailyTaskScheduler, runDailyGenerationForAllUsers };
