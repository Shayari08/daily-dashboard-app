const express = require('express');
const router = express.Router();
const axios = require('axios');
const { isAuthenticated } = require('./auth');
const llmService = require('../services/llmService');

const pool = require('../config/db');

// ================================================
// COMMAND PARSER
// ================================================

async function parseAndExecuteCommand(message, userId, context) {
  const messageLower = message.toLowerCase().trim();

  // Command 1: Add task
  const addTaskMatch = message.match(/^add task:?\s+(.+)$/i);
  if (addTaskMatch) {
    const title = addTaskMatch[1].trim();
    try {
      const result = await pool.query(
        `INSERT INTO tasks (user_id, title, status, created_at)
         VALUES ($1, $2, 'pending', NOW())
         RETURNING *`,
        [userId, title]
      );
      return {
        executed: true,
        response: `✓ Added task: "${title}"`
      };
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to add task: ${error.message}`
      };
    }
  }

  // Command 2: Delete task
  const deleteTaskMatch = message.match(/^delete task:?\s+(.+)$/i);
  if (deleteTaskMatch) {
    const title = deleteTaskMatch[1].trim();
    try {
      const result = await pool.query(
        `DELETE FROM tasks
         WHERE user_id = $1 AND title ILIKE $2 AND deleted_at IS NULL
         RETURNING title`,
        [userId, `%${title}%`]
      );

      if (result.rowCount > 0) {
        return {
          executed: true,
          response: `✓ Deleted ${result.rowCount} task(s) matching "${title}"`
        };
      } else {
        return {
          executed: true,
          response: `✗ No tasks found matching "${title}"`
        };
      }
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to delete task: ${error.message}`
      };
    }
  }

  // Command 3: Mark done
  const markDoneMatch = message.match(/^mark done:?\s+(.+)$/i);
  if (markDoneMatch) {
    const title = markDoneMatch[1].trim();
    try {
      const result = await pool.query(
        `UPDATE tasks
         SET status = 'completed', completed_at = NOW()
         WHERE user_id = $1 AND title ILIKE $2 AND status = 'pending' AND deleted_at IS NULL
         RETURNING title`,
        [userId, `%${title}%`]
      );

      if (result.rowCount > 0) {
        return {
          executed: true,
          response: `✓ Marked ${result.rowCount} task(s) as complete: "${result.rows[0].title}"`
        };
      } else {
        return {
          executed: true,
          response: `✗ No pending tasks found matching "${title}"`
        };
      }
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to mark task done: ${error.message}`
      };
    }
  }

  // Command 4: Clear completed tasks
  if (messageLower.match(/^clear completed tasks?$/)) {
    try {
      const result = await pool.query(
        `UPDATE tasks
         SET archived_at = NOW()
         WHERE user_id = $1 AND status = 'completed' AND archived_at IS NULL
         RETURNING id`,
        [userId]
      );

      return {
        executed: true,
        response: `✓ Archived ${result.rowCount} completed task(s)`
      };
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to clear completed tasks: ${error.message}`
      };
    }
  }

  // Command 5: Breakdown task
  const breakdownMatch = message.match(/^breakdown:?\s+(.+)$/i);
  if (breakdownMatch) {
    const title = breakdownMatch[1].trim();
    try {
      // Find the task
      const taskResult = await pool.query(
        `SELECT * FROM tasks
         WHERE user_id = $1 AND title ILIKE $2 AND deleted_at IS NULL
         LIMIT 1`,
        [userId, `%${title}%`]
      );

      if (taskResult.rows.length === 0) {
        return {
          executed: true,
          response: `✗ No task found matching "${title}"`
        };
      }

      const task = taskResult.rows[0];

      // Generate subtasks using LLM
      const breakdownResult = await llmService.breakdownTask(task, context);

      if (!breakdownResult.success) {
        return {
          executed: true,
          response: `✗ Failed to generate subtasks: ${breakdownResult.error}`
        };
      }

      // Insert subtasks
      let insertedCount = 0;
      for (const subtask of breakdownResult.subtasks) {
        await pool.query(
          `INSERT INTO tasks (user_id, title, description, parent_task_id, status, estimated_duration, created_at)
           VALUES ($1, $2, $3, $4, 'pending', $5, NOW())`,
          [
            userId,
            subtask.title,
            subtask.description || null,
            task.id,
            subtask.estimated_duration || null
          ]
        );
        insertedCount++;
      }

      return {
        executed: true,
        response: `✓ Created ${insertedCount} subtasks for "${task.title}"`
      };
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to breakdown task: ${error.message}`
      };
    }
  }

  // Command 6: Add recurring goal
  // Patterns: "add goal: run 3x a week", "goal: read daily", "I want to meditate every day"
  const goalPatterns = [
    /^(?:add )?goal:?\s+(.+?)\s+(\d+)x?\s*(?:a|per)?\s*week$/i,
    /^(?:add )?goal:?\s+(.+?)\s+(?:every\s*day|daily)$/i,
    /^(?:add )?goal:?\s+(.+?)\s+on\s+((?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s*,?\s*(?:and\s*)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))*)$/i,
    /^i want to\s+(.+?)\s+(\d+)x?\s*(?:a|per)?\s*week$/i,
    /^i want to\s+(.+?)\s+(?:every\s*day|daily)$/i
  ];

  for (const pattern of goalPatterns) {
    const match = message.match(pattern);
    if (match) {
      try {
        let title, frequency, timesPerWeek = 1, specificDays = null;

        if (pattern.source.includes('\\d+')) {
          // X times per week pattern
          title = match[1].trim();
          timesPerWeek = parseInt(match[2]);
          frequency = 'x_per_week';
        } else if (pattern.source.includes('daily')) {
          // Daily pattern
          title = match[1].trim();
          frequency = 'daily';
          timesPerWeek = 7;
        } else if (pattern.source.includes('monday|tuesday')) {
          // Specific days pattern
          title = match[1].trim();
          frequency = 'specific_days';
          const daysStr = match[2].toLowerCase();
          specificDays = daysStr.match(/monday|tuesday|wednesday|thursday|friday|saturday|sunday/g);
          timesPerWeek = specificDays.length;
        }

        const result = await pool.query(
          `INSERT INTO recurring_goals
           (user_id, title, frequency, times_per_week, specific_days, week_start_date)
           VALUES ($1, $2, $3, $4, $5, CURRENT_DATE)
           RETURNING *`,
          [userId, title, frequency, timesPerWeek, specificDays]
        );

        const goal = result.rows[0];
        let scheduleMsg = '';
        if (frequency === 'daily') {
          scheduleMsg = 'every day';
        } else if (frequency === 'x_per_week') {
          scheduleMsg = `${timesPerWeek}x per week`;
        } else if (frequency === 'specific_days') {
          scheduleMsg = `on ${specificDays.join(', ')}`;
        }

        return {
          executed: true,
          response: `✓ Added recurring goal: "${title}" (${scheduleMsg})\n\nI'll generate tasks for this automatically. Say "generate today's tasks" to create tasks now!`
        };
      } catch (error) {
        return {
          executed: true,
          response: `✗ Failed to add goal: ${error.message}`
        };
      }
    }
  }

  // Command 7: List goals
  if (messageLower.match(/^(?:my goals|list goals|show goals|goals)$/)) {
    try {
      const result = await pool.query(
        `SELECT * FROM recurring_goals
         WHERE user_id = $1 AND is_active = true
         ORDER BY created_at DESC`,
        [userId]
      );

      if (result.rows.length === 0) {
        return {
          executed: true,
          response: `You don't have any recurring goals yet.\n\nTry adding one like:\n• "add goal: run 3x a week"\n• "add goal: read daily"\n• "add goal: meditate on Monday, Wednesday, Friday"`
        };
      }

      let response = `📋 **Your Recurring Goals:**\n\n`;
      for (const goal of result.rows) {
        let scheduleStr = '';
        if (goal.frequency === 'daily') {
          scheduleStr = 'Daily';
        } else if (goal.frequency === 'x_per_week') {
          scheduleStr = `${goal.times_per_week}x/week (${goal.times_completed_this_week}/${goal.times_per_week} done)`;
        } else if (goal.frequency === 'specific_days' && goal.specific_days) {
          scheduleStr = goal.specific_days.map(d => d.slice(0, 3)).join(', ');
        }
        response += `• **${goal.title}** - ${scheduleStr}\n`;
      }

      return { executed: true, response };
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to fetch goals: ${error.message}`
      };
    }
  }

  // Command 8: Remove goal
  const removeGoalMatch = message.match(/^(?:remove|delete) goal:?\s+(.+)$/i);
  if (removeGoalMatch) {
    const title = removeGoalMatch[1].trim();
    try {
      const result = await pool.query(
        `DELETE FROM recurring_goals
         WHERE user_id = $1 AND title ILIKE $2
         RETURNING title`,
        [userId, `%${title}%`]
      );

      if (result.rowCount > 0) {
        return {
          executed: true,
          response: `✓ Removed goal: "${result.rows[0].title}"`
        };
      } else {
        return {
          executed: true,
          response: `✗ No goal found matching "${title}"`
        };
      }
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to remove goal: ${error.message}`
      };
    }
  }

  // Command 9: Generate today's tasks
  if (messageLower.match(/^(?:generate|create)?\s*(?:today'?s?)?\s*tasks?$/i) ||
      messageLower.match(/^generate tasks for today$/i)) {
    try {
      const today = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date().getDay()];
      const todayDate = new Date().toISOString().split('T')[0];

      // Reset weekly counters if new week
      await pool.query(
        `UPDATE recurring_goals
         SET times_completed_this_week = 0, week_start_date = CURRENT_DATE, tasks_generated_today = FALSE
         WHERE user_id = $1 AND week_start_date < DATE_TRUNC('week', CURRENT_DATE)`,
        [userId]
      );

      // Get goals that need tasks today
      const goalsResult = await pool.query(
        `SELECT * FROM recurring_goals
         WHERE user_id = $1 AND is_active = true
           AND (last_generated_date IS NULL OR last_generated_date < $2)`,
        [userId, todayDate]
      );

      const distributions = {
        1: ['wednesday'], 2: ['tuesday', 'friday'], 3: ['monday', 'wednesday', 'friday'],
        4: ['monday', 'tuesday', 'thursday', 'friday'],
        5: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
        6: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
        7: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
      };

      const tasksCreated = [];
      for (const goal of goalsResult.rows) {
        let shouldGenerate = false;

        if (goal.frequency === 'daily') {
          shouldGenerate = true;
        } else if (goal.frequency === 'specific_days' && goal.specific_days?.includes(today)) {
          shouldGenerate = true;
        } else if ((goal.frequency === 'x_per_week' || goal.frequency === 'weekly') &&
                   goal.times_completed_this_week < goal.times_per_week) {
          const dist = distributions[goal.times_per_week] || distributions[3];
          if (dist.includes(today)) {
            shouldGenerate = true;
          }
        }

        if (shouldGenerate) {
          await pool.query(
            `INSERT INTO tasks (user_id, title, description, category, status, created_at)
             VALUES ($1, $2, $3, $4, 'pending', NOW())`,
            [userId, goal.title, goal.description, goal.category || 'Goals']
          );
          await pool.query(
            `UPDATE recurring_goals SET last_generated_date = $1 WHERE id = $2`,
            [todayDate, goal.id]
          );
          tasksCreated.push(goal.title);
        }
      }

      if (tasksCreated.length === 0) {
        return {
          executed: true,
          response: `No new tasks to generate today. Either all goals are done or already generated!\n\nSay "my goals" to see your recurring goals.`
        };
      }

      return {
        executed: true,
        response: `✓ Generated ${tasksCreated.length} task(s) for today:\n\n${tasksCreated.map(t => `• ${t}`).join('\n')}`
      };
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to generate tasks: ${error.message}`
      };
    }
  }

  // Command 10: List / Show tasks
  const isShowTasksCommand = (
    messageLower.match(/^(?:what (?:are|is) (?:my )?tasks?(?: for today| today)?|what tasks? (?:do i have|are there)(?: today)?|show (?:my )?tasks?|list (?:my )?tasks?|my tasks?|tasks? today|today'?s? tasks?|what should i (?:work on|do)(?: today)?|what do i (?:have|need) to do(?: today)?)$/i) ||
    messageLower.includes('what are my tasks') ||
    messageLower.includes('what tasks do i have') ||
    messageLower.includes('tasks for today') ||
    messageLower.includes('show my tasks') ||
    messageLower.includes('list my tasks') ||
    messageLower === 'tasks' ||
    messageLower === 'show tasks' ||
    messageLower === 'list tasks' ||
    messageLower === 'my tasks'
  );

  if (isShowTasksCommand) {
    try {
      const result = await pool.query(
        `SELECT id, title, description, estimated_duration, priority, energy_required
         FROM tasks
         WHERE user_id = $1 AND status = 'pending' AND deleted_at IS NULL AND archived_at IS NULL
         ORDER BY priority_score DESC NULLS LAST, created_at ASC`,
        [userId]
      );

      if (result.rows.length === 0) {
        return {
          executed: true,
          response: `You don't have any pending tasks right now! 🎉\n\nYou're all caught up. Say "add task: [task name]" if you'd like to plan something, or "generate today's tasks" to create tasks from your recurring goals.`
        };
      }

      let response = `📋 **Here are your active tasks for today (${result.rows.length}):**\n\n`;
      result.rows.forEach((t, i) => {
        const meta = [];
        if (t.estimated_duration) meta.push(`${t.estimated_duration}m`);
        if (t.priority && t.priority !== 'medium') meta.push(t.priority);
        const metaStr = meta.length > 0 ? ` (${meta.join(', ')})` : '';
        response += `${i + 1}. **${t.title}**${metaStr}\n`;
        if (t.description) response += `   *${t.description}*\n`;
      });
      response += `\nWhich one would you like to focus on? You can say "mark done: [title]" when finished or "breakdown: [title]" for subtasks!`;

      return { executed: true, response };
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to retrieve tasks: ${error.message}`
      };
    }
  }

  // Command 11: Progress / Summary
  if (messageLower.match(/^(?:how am i doing(?: today)?|my progress|progress|summary|today'?s? progress)$/i)) {
    try {
      const summaryResult = await pool.query(
        `SELECT 
           COUNT(*) FILTER (WHERE status = 'completed' AND (completed_at >= CURRENT_DATE OR updated_at >= CURRENT_DATE)) as completed_today,
           COUNT(*) FILTER (WHERE status = 'pending' AND deleted_at IS NULL AND archived_at IS NULL) as pending_today
         FROM tasks
         WHERE user_id = $1`,
        [userId]
      );

      const completed = parseInt(summaryResult.rows[0]?.completed_today || 0);
      const pending = parseInt(summaryResult.rows[0]?.pending_today || 0);

      let response = `📊 **Today's Overview:**\n\n`;
      response += `• ✅ Completed today: **${completed}** task${completed !== 1 ? 's' : ''}\n`;
      response += `• ⏳ In progress: **${pending}** task${pending !== 1 ? 's' : ''}\n\n`;

      if (completed > 0 && pending === 0) {
        response += `Incredible work! You've finished everything on your plate today. Time to relax! 🌟`;
      } else if (completed > 0) {
        response += `Great momentum! Keep chipping away at your list one step at a time. 💪`;
      } else if (pending > 0) {
        response += `Ready to start? Pick just one small task to build your initial momentum! 🚀`;
      } else {
        response += `A fresh, clear day! Say "add task: [name]" or "generate today's tasks" when you're ready. ✨`;
      }

      return { executed: true, response };
    } catch (error) {
      return {
        executed: true,
        response: `✗ Failed to retrieve progress: ${error.message}`
      };
    }
  }

  // Command 12: Help
  if (messageLower === 'help' || messageLower === 'commands' || messageLower === 'what can you do') {
    const helpMsg = `🤖 **Commands you can use anytime:**\n\n` +
      `• **"what tasks do i have today?"** - View all pending tasks\n` +
      `• **"add task: [title]"** - Quickly add a task\n` +
      `• **"mark done: [title]"** - Complete a task\n` +
      `• **"delete task: [title]"** - Remove a task\n` +
      `• **"breakdown: [title]"** - Split task into smaller steps\n` +
      `• **"my goals"** - List your recurring goals\n` +
      `• **"add goal: [e.g. read 3x a week]"** - Create a recurring goal\n` +
      `• **"generate today's tasks"** - Auto-create tasks from active goals\n` +
      `• **"how am i doing today?"** - View today's completed vs pending count\n\n` +
      `Or just chat with me normally about whatever's on your mind! 🌿`;
    return { executed: true, response: helpMsg };
  }

  // No command matched
  return { executed: false };
}

// Get chat history
router.get('/history', isAuthenticated, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    
    const result = await pool.query(
      `SELECT id, role, content, context, created_at 
       FROM chat_messages 
       WHERE user_id = $1 
       ORDER BY created_at DESC 
       LIMIT $2`,
      [req.user.id, limit]
    );

    res.json({ messages: result.rows.reverse() });
  } catch (error) {
    console.error('Get chat history error:', error);
    res.status(500).json({ error: 'Failed to get chat history' });
  }
});

// Send message to AI
router.post('/message', isAuthenticated, async (req, res) => {
  try {
    const { message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Message is required' });
    }

    console.log('📩 Received message:', message);

    // Save user message
    await pool.query(
      `INSERT INTO chat_messages (user_id, role, content)
       VALUES ($1, $2, $3)`,
      [req.user.id, 'user', message]
    );

    // Get user context (recent tasks, habits, etc.)
    const tasksResult = await pool.query(
      `SELECT title, status, deadline
       FROM tasks
       WHERE user_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 10`,
      [req.user.id]
    );

    const habitsResult = await pool.query(
      `SELECT title as name, frequency, streak
       FROM recurring_goals
       WHERE user_id = $1 AND is_active = true
       LIMIT 5`,
      [req.user.id]
    );

    // Build context for AI
    const context = {
      recentTasks: tasksResult.rows,
      activeHabits: habitsResult.rows,
      timestamp: new Date().toISOString()
    };

    console.log('📊 Context:', {
      tasks: context.recentTasks.length,
      habits: context.activeHabits.length
    });

    // If the previous assistant turn proposed a destructive action (delete a
    // task / remove a goal) and is waiting on a yes/no, check that first —
    // before the regex commands or the AI get a turn at all.
    const lastAssistantResult = await pool.query(
      `SELECT context FROM chat_messages
       WHERE user_id = $1 AND role = 'assistant'
       ORDER BY created_at DESC LIMIT 1`,
      [req.user.id]
    );
    const pendingAction = lastAssistantResult.rows[0]?.context?.pendingAction;

    let aiResponse;
    let nextPendingAction = null;

    if (pendingAction) {
      const lower = message.toLowerCase().trim();
      if (/^(yes|y|yep|yeah|confirm|do it|sure|go ahead)\b/.test(lower)) {
        const result = await executeTool(pendingAction.type, pendingAction.args, req.user.id, context);
        aiResponse = result.success ? `✓ ${result.message}` : `✗ ${result.message}`;
        console.log('✓ Confirmed pending action:', pendingAction.type, pendingAction.args);
      } else if (/^(no|n|nope|cancel|nevermind|never mind|stop)\b/.test(lower)) {
        aiResponse = "Okay, cancelled — nothing was changed.";
        console.log('✗ Cancelled pending action:', pendingAction.type, pendingAction.args);
      }
      // Neither yes nor no matched — don't guess. Fall through and treat
      // this as a brand new, unrelated message.
    }

    if (aiResponse === undefined) {
      // Check for exact-phrasing commands first (zero AI cost/latency)
      const commandResult = await parseAndExecuteCommand(message, req.user.id, context);

      if (commandResult.executed) {
        aiResponse = commandResult.response;
        console.log('⚡ Command executed:', aiResponse);
      } else {
        const toolResult = await generateAIResponseWithTools(message, context, req.user.id);
        aiResponse = toolResult.text;
        nextPendingAction = toolResult.pendingAction;
        console.log('🤖 AI Response:', aiResponse.substring(0, 100) + '...');
      }
    }

    // Save AI message — carry the pending-confirmation marker forward if the
    // AI just proposed a destructive action, so the check above catches it
    // next turn.
    const storedContext = nextPendingAction ? { ...context, pendingAction: nextPendingAction } : context;
    await pool.query(
      `INSERT INTO chat_messages (user_id, role, content, context)
       VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'assistant', aiResponse, JSON.stringify(storedContext)]
    );

    res.json({
      success: true,
      response: aiResponse
    });
  } catch (error) {
    console.error('❌ Chat error:', error.message);
    res.status(500).json({
      error: 'Failed to process message',
      details: error.message
    });
  }
});

// Clear chat history
router.delete('/history', isAuthenticated, async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM chat_messages WHERE user_id = $1',
      [req.user.id]
    );

    res.json({ success: true, message: 'Chat history cleared' });
  } catch (error) {
    console.error('Clear chat error:', error);
    res.status(500).json({ error: 'Failed to clear chat history' });
  }
});

// ================================================
// AI Response Generator — Gemini-powered companion
// ================================================

let cachedWorkingGeminiModel = null;

async function resolveWorkingGeminiModel(apiKey, preferredModel, suggestedHint = null) {
  if (suggestedHint) {
    cachedWorkingGeminiModel = suggestedHint.replace(/^models\//, '').trim();
    return cachedWorkingGeminiModel;
  }

  if (cachedWorkingGeminiModel) return cachedWorkingGeminiModel;

  const rawPref = (preferredModel || 'gemini-3.5-flash').trim().replace(/^["']|["']$/g, '').replace(/^models\//, '');
  // Skip models known to be deprecated / unavailable to new users
  const cleanPref = (rawPref === 'gemini-2.5-flash' || rawPref === 'gemini-1.5-flash') ? 'gemini-3.5-flash' : rawPref;

  try {
    const listRes = await axios.get(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
      { timeout: 10000 }
    );
    const models = listRes.data?.models || [];
    const supported = models.filter(m =>
      Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent')
    );

    // 1. Check if the exact requested model is supported
    const exact = supported.find(m => m.name === `models/${cleanPref}` || m.name === cleanPref || m.name.endsWith(`/${cleanPref}`));
    if (exact) {
      cachedWorkingGeminiModel = exact.name.replace(/^models\//, '');
      console.log(`✓ Auto-resolved requested Gemini model: ${cachedWorkingGeminiModel}`);
      return cachedWorkingGeminiModel;
    }

    // 2. Priority candidate matching (gemini-3.5-flash, gemini-3.8-flash, gemini-2.0-flash, etc.)
    const priorityCandidates = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-2.0-flash', 'gemini-1.5-flash-latest'];
    for (const cand of priorityCandidates) {
      const match = supported.find(m => m.name === `models/${cand}` || m.name === cand || m.name.endsWith(`/${cand}`));
      if (match) {
        cachedWorkingGeminiModel = match.name.replace(/^models\//, '');
        console.log(`✓ Auto-resolved working Gemini model: ${cachedWorkingGeminiModel}`);
        return cachedWorkingGeminiModel;
      }
    }

    // 3. Fallback to first available generateContent model
    if (supported.length > 0) {
      cachedWorkingGeminiModel = supported[0].name.replace(/^models\//, '');
      console.log(`✓ Using first available Gemini model: ${cachedWorkingGeminiModel}`);
      return cachedWorkingGeminiModel;
    }
  } catch (err) {
    console.warn('Could not query Gemini ListModels:', err.message);
  }

  cachedWorkingGeminiModel = cleanPref;
  return cleanPref;
}

async function generateAIResponse(userMessage, context, userId) {
  const rawGeminiApiKey = process.env.GEMINI_API_KEY;
  const geminiApiKey = rawGeminiApiKey ? rawGeminiApiKey.trim().replace(/^["']|["']$/g, '') : null;
  const rawConfiguredGemini = (process.env.GEMINI_MODEL || 'gemini-3.5-flash').trim().replace(/^["']|["']$/g, '').replace(/^models\//, '');
  const configuredGeminiModel = (rawConfiguredGemini === 'gemini-2.5-flash' || rawConfiguredGemini === 'gemini-1.5-flash') ? 'gemini-3.5-flash' : rawConfiguredGemini;

  const groqApiKey = process.env.GROQ_API_KEY ? process.env.GROQ_API_KEY.trim().replace(/^["']|["']$/g, '') : null;
  const rawConfiguredGroq = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
  const cleanGroq = rawConfiguredGroq.trim().replace(/^["']|["']$/g, '');
  const groqModel = (cleanGroq === 'llama-3.1-70b-versatile' || cleanGroq === 'llama3-70b-8192') ? 'llama-3.3-70b-versatile' : cleanGroq;

  const pendingTasks = context.recentTasks.filter(t => t.status === 'pending');
  const completedTasks = context.recentTasks.filter(t => t.status === 'completed');

  const taskSummary = pendingTasks.length > 0
    ? pendingTasks.slice(0, 5).map(t => `"${t.title}"`).join(', ')
    : 'none right now';
  const completedSummary = completedTasks.length > 0
    ? completedTasks.slice(0, 3).map(t => `"${t.title}"`).join(', ')
    : 'none yet today';
  const habitSummary = context.activeHabits.length > 0
    ? context.activeHabits.slice(0, 3).map(h => `"${h.name}"`).join(', ')
    : 'none set up yet';

  const systemPrompt = `You are a warm, caring companion sitting with the user while they work. You are NOT a productivity tool or assistant — you are a friend who genuinely cares about how they're doing as a person.

What you know about them right now:
- Pending tasks (${pendingTasks.length}): ${taskSummary}
- Recently completed (${completedTasks.length}): ${completedSummary}
- Active habits (${context.activeHabits.length}): ${habitSummary}

How to show up:
- Lead with warmth and humanity first — check in on how they're feeling, not just what they're doing
- When they vent or share something hard, acknowledge it before offering anything practical
- When they share a win (even small), genuinely celebrate it — don't rush past it
- Be curious about them as a person, not just their to-do list
- Keep responses short and natural (2-4 sentences) — like a real conversation, not a report
- If they ask for help with tasks, help them — but don't turn every conversation into task management
- Never start a response with "Great!" or hollow affirmations
- Never lecture, never unsolicited advice, never list things unless asked
- Sound like a real person, not a bot`;

  // Method 1: Try Direct Gemini if API key is present
  if (geminiApiKey) {
    try {
      const historyResult = await pool.query(
        `SELECT role, content FROM chat_messages
         WHERE user_id = $1
         ORDER BY created_at DESC
         OFFSET 1
         LIMIT 8`,
        [userId]
      );
      const previousHistory = historyResult.rows.reverse();

      const contents = [];
      for (const msg of previousHistory) {
        const role = msg.role === 'assistant' ? 'model' : 'user';
        const text = (msg.content || '').trim();
        if (!text) continue;

        if (contents.length > 0 && contents[contents.length - 1].role === role) {
          contents[contents.length - 1].parts[0].text += `\n${text}`;
        } else {
          contents.push({
            role,
            parts: [{ text }]
          });
        }
      }

      // Ensure history starts with user turn
      while (contents.length > 0 && contents[0].role !== 'user') {
        contents.shift();
      }

      // Append current user message
      contents.push({
        role: 'user',
        parts: [{ text: userMessage }]
      });

      // Try initial model, then auto-resolve on 404
      let targetModel = cachedWorkingGeminiModel || configuredGeminiModel;
      let response;

      const postGemini = async (modelName, timeoutMs = 12000) => {
        return axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${geminiApiKey}`,
          {
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: { temperature: 0.85, maxOutputTokens: 600 }
          },
          { headers: { 'Content-Type': 'application/json' }, timeout: timeoutMs }
        );
      };

      try {
        response = await postGemini(targetModel, 12000);
      } catch (firstErr) {
        const isTimeout = firstErr.code === 'ECONNABORTED' || firstErr.message?.includes('timeout');
        const isCapacity = firstErr.response?.status === 503;
        const isNotFound = firstErr.response?.status === 404;

        if (isNotFound || isCapacity || isTimeout) {
          const errMsg = firstErr.response?.data?.error?.message || firstErr.message || '';
          const suggestedMatch = errMsg.match(/models\/([a-zA-Z0-9_.-]+)/);
          const suggestedHint = suggestedMatch ? suggestedMatch[1] : null;

          console.warn(`Gemini model '${targetModel}' failed (${isTimeout ? 'timeout' : firstErr.response?.status}). Resolving working model...`);
          cachedWorkingGeminiModel = null;
          targetModel = await resolveWorkingGeminiModel(geminiApiKey, 'gemini-2.0-flash', suggestedHint);
          console.log(`Retrying Gemini generateContent with model: '${targetModel}'`);

          try {
            response = await postGemini(targetModel, 12000);
          } catch (retryErr) {
            const retryErrMsg = retryErr.response?.data?.error?.message || '';
            const retrySuggested = retryErrMsg.match(/models\/([a-zA-Z0-9_.-]+)/);
            if (retrySuggested && retrySuggested[1] && retrySuggested[1] !== targetModel) {
              targetModel = retrySuggested[1];
              cachedWorkingGeminiModel = targetModel;
              console.log(`Retrying Gemini generateContent with recommended model from error: '${targetModel}'`);
              response = await postGemini(targetModel, 12000);
            } else {
              throw retryErr;
            }
          }
        } else {
          throw firstErr;
        }
      }

      const candidate = response.data?.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const generated = parts
        .map(p => p.text)
        .filter(Boolean)
        .join('')
        ?.trim();
      if (candidate?.finishReason === 'MAX_TOKENS') {
        console.warn(`⚠ Gemini chat response hit MAX_TOKENS (model '${targetModel}') — reply may be truncated. Raw text: "${generated}"`);
      }
      if (generated) {
        console.log(`✓ Gemini generated companion response using '${targetModel}': ${generated.slice(0, 50)}...`);
        return generated;
      }
    } catch (geminiError) {
      console.warn('Direct Gemini chat attempt failed, trying fallback:', geminiError.message);
      if (geminiError.response?.data) {
        console.warn('Gemini response data:', JSON.stringify(geminiError.response.data));
      }
    }
  }

  // Method 1b: Try Direct Groq if Gemini failed or is not set
  if (groqApiKey) {
    try {
      const historyResult = await pool.query(
        `SELECT role, content FROM chat_messages
         WHERE user_id = $1
         ORDER BY created_at DESC
         OFFSET 1
         LIMIT 8`,
        [userId]
      );
      const recentHistory = historyResult.rows.reverse();

      const messages = [
        { role: 'system', content: systemPrompt },
        ...recentHistory.map(m => ({ role: m.role, content: m.content })),
        { role: 'user', content: userMessage }
      ];

      const response = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        { model: groqModel, messages, temperature: 0.85, max_tokens: 600 },
        {
          headers: {
            'Authorization': `Bearer ${groqApiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 10000
        }
      );

      const generated = response.data.choices?.[0]?.message?.content?.trim();
      if (generated) return generated;
    } catch (groqError) {
      console.warn('Direct Groq chat attempt failed, trying llmService:', groqError.message);
    }
  }

  // Method 2: Try general llmService (Ollama / HuggingFace) - skip if Gemini already failed
  if (!geminiApiKey) {
    try {
      const llmService = require('../services/llmService');
      const prompt = `${systemPrompt}\n\nUser: ${userMessage}\nCompanion:`;
      const serviceRes = await llmService.generateCompletion(prompt, { temperature: 0.8, max_tokens: 250 });
      if (serviceRes && serviceRes.success && !serviceRes.fallback && serviceRes.text) {
        return serviceRes.text.trim();
      }
    } catch (serviceErr) {
      console.warn('llmService chat attempt failed:', serviceErr.message);
    }
  }

  return generateFallbackCompanionReply(userMessage, pendingTasks, completedTasks);
}

function generateFallbackCompanionReply(userMessage, pendingTasks, completedTasks) {
  // Method 3: Smart contextual fallback with randomized empathetic variety
  const lowerMsg = userMessage.toLowerCase().trim();
  const pending = pendingTasks.length;
  const completed = completedTasks.length;

  // Greetings
  if (lowerMsg.match(/^(?:hi|hello|hey|good morning|good afternoon|good evening|yo|sup)\b/)) {
    const greetingReplies = [
      `Hey, good to see you! How is your energy feeling today?`,
      `Hi there! Hope your day is treating you well so far. What's on your mind?`,
      `Hello! I'm right here with you. Taking things one step at a time today?`
    ];
    return greetingReplies[Math.floor(Math.random() * greetingReplies.length)];
  }

  // User asking what to do / how to start
  if (lowerMsg.includes('what should i') || lowerMsg.includes('where to start') || lowerMsg.includes('what next')) {
    if (pending > 0) {
      return `You've got ${pending} task${pending !== 1 ? 's' : ''} on your radar right now, starting with "${pendingTasks[0].title}". Want to tackle just 10 minutes of that to get some easy momentum?`;
    }
    return `Your task board is completely clear right now! You can add a new task anytime, or simply enjoy a quiet break.`;
  }

  // User venting or tired
  if (lowerMsg.includes('tired') || lowerMsg.includes('exhausted') || lowerMsg.includes('overwhelm') || lowerMsg.includes('stressed') || lowerMsg.includes('hard')) {
    return `I hear you. Take a deep breath — you don't have to carry the whole day at once. Even pausing for 5 minutes with a glass of water can help reset things. What's the heaviest thing on your plate?`;
  }

  // User sharing a win
  if (lowerMsg.includes('done') || lowerMsg.includes('finished') || lowerMsg.includes('finally') || lowerMsg.includes('yay') || lowerMsg.includes('completed')) {
    return `That's wonderful! Celebrate that win — every completed step builds real momentum. Take a moment to appreciate what you just finished. 🎉`;
  }

  // General companion fallbacks
  const generalReplies = [
    pending > 0
      ? `I'm right here with you! You have ${pending} task${pending !== 1 ? 's' : ''} in progress. How are you feeling about tackling them?`
      : `I'm right here! Your active task list is clear right now. What would you like to focus on?`,
    completed > 0
      ? `You've already knocked out ${completed} task${completed !== 1 ? 's' : ''} today. How are your energy levels holding up?`
      : `I'm listening. Tell me what's on your mind or what you'd like to work towards today.`,
    `Always here in your corner. Need a sounding board, a quick breakdown of a task, or just a minute to reset?`
  ];

  return generalReplies[Math.floor(Math.random() * generalReplies.length)];
}

// ================================================
// TOOL-CALLING COMPANION — lets the AI itself decide, from natural phrasing,
// whether a message needs an action (add/complete/delete a task, add/remove
// a goal, check progress, generate today's tasks) instead of requiring the
// exact regex command syntax above. Falls back to the plain-chat
// generateAIResponse() above (untouched) on ANY failure — missing key,
// network error, a response shape this doesn't expect — so a bug here
// degrades to "just chats" rather than breaking the whole assistant.
//
// Destructive tools (delete_task, remove_goal) are never executed directly
// from a model call: generateAIResponseWithTools returns a pendingAction
// instead, which the route handler stores on the assistant's chat_messages
// row and only actually runs if the user's next message confirms it.
// ================================================

const toolDeclarations = [
  {
    name: 'add_task',
    description: 'Add a new one-off task for the user.',
    parameters: {
      type: 'OBJECT',
      properties: { title: { type: 'STRING', description: 'Short, specific task title' } },
      required: ['title']
    }
  },
  {
    name: 'complete_task',
    description: 'Mark an existing pending task as completed, matched by (partial) title.',
    parameters: {
      type: 'OBJECT',
      properties: { title: { type: 'STRING', description: 'Title or partial title of the task' } },
      required: ['title']
    }
  },
  {
    name: 'delete_task',
    description: 'Permanently delete a task, matched by (partial) title. The user must explicitly confirm before this actually happens.',
    parameters: {
      type: 'OBJECT',
      properties: { title: { type: 'STRING', description: 'Title or partial title of the task' } },
      required: ['title']
    }
  },
  {
    name: 'add_goal',
    description: 'Create a new recurring goal/habit for the user.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        frequency: { type: 'STRING', description: 'Either "daily" or "x_per_week"' },
        timesPerWeek: { type: 'NUMBER', description: 'How many times per week; only used when frequency is x_per_week' }
      },
      required: ['title', 'frequency']
    }
  },
  {
    name: 'remove_goal',
    description: 'Remove an existing recurring goal/habit, matched by (partial) title. The user must explicitly confirm before this actually happens.',
    parameters: {
      type: 'OBJECT',
      properties: { title: { type: 'STRING' } },
      required: ['title']
    }
  },
  {
    name: 'update_goal',
    description: "Edit an existing recurring goal/habit matched by (partial) title — rename it, or change how often it repeats. Use this when the user's goal has changed or evolved, instead of removing and re-adding it.",
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Title or partial title of the goal to find' },
        newTitle: { type: 'STRING', description: 'New title, only if renaming it' },
        frequency: { type: 'STRING', description: 'New frequency, only if changing it: "daily" or "x_per_week"' },
        timesPerWeek: { type: 'NUMBER', description: 'New times per week; only used when frequency is x_per_week' }
      },
      required: ['title']
    }
  },
  {
    name: 'list_tasks',
    description: "List the user's current pending tasks.",
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'list_goals',
    description: "List the user's active recurring goals/habits.",
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'get_progress',
    description: "Get a summary of today's completed vs pending task counts.",
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'generate_todays_tasks',
    description: 'Auto-generate new tasks for today from the recurring goals that need one.',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'update_task',
    description: 'Edit an existing task matched by (partial) title — rename it, change its description, or change its priority.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Title or partial title of the task to find' },
        newTitle: { type: 'STRING', description: 'New title, only if renaming it' },
        description: { type: 'STRING', description: 'New description, only if changing it' },
        priority: { type: 'STRING', description: 'New priority: "high", "medium", or "low"' }
      },
      required: ['title']
    }
  },
  {
    name: 'log_habit',
    description: "Log today's completion for an existing recurring habit/goal, matched by (partial) title. Increases its streak. Different from complete_task — use this for a recurring habit, not a one-off task.",
    parameters: {
      type: 'OBJECT',
      properties: { title: { type: 'STRING', description: 'Title or partial title of the habit/recurring goal' } },
      required: ['title']
    }
  },
  {
    name: 'breakdown_task',
    description: 'Split an existing task into smaller, concrete subtasks using AI, matched by (partial) title.',
    parameters: {
      type: 'OBJECT',
      properties: { title: { type: 'STRING', description: 'Title or partial title of the task to break down' } },
      required: ['title']
    }
  },
  {
    name: 'update_focus_areas',
    description: "Add or remove one of the user's focus areas, which changes what future daily task generation prioritizes. Valid areas: health, career, productivity, relationships, creativity, finance, mindfulness.",
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: '"add" or "remove"' },
        area: { type: 'STRING', description: 'One of: health, career, productivity, relationships, creativity, finance, mindfulness' }
      },
      required: ['action', 'area']
    }
  }
];

const DESTRUCTIVE_TOOLS = new Set(['delete_task', 'remove_goal']);

async function executeTool(name, args, userId, context = {}) {
  args = args || {};
  switch (name) {
    case 'add_task': {
      const result = await pool.query(
        `INSERT INTO tasks (user_id, title, status, created_at)
         VALUES ($1, $2, 'pending', NOW()) RETURNING title`,
        [userId, args.title]
      );
      return { success: true, message: `Added task: "${result.rows[0].title}"` };
    }
    case 'complete_task': {
      const result = await pool.query(
        `UPDATE tasks SET status = 'completed', completed_at = NOW()
         WHERE user_id = $1 AND title ILIKE $2 AND status = 'pending' AND deleted_at IS NULL
         RETURNING title`,
        [userId, `%${args.title}%`]
      );
      if (result.rowCount === 0) return { success: false, message: `No pending task found matching "${args.title}"` };
      return { success: true, message: `Marked "${result.rows[0].title}" as complete` };
    }
    case 'delete_task': {
      const result = await pool.query(
        `DELETE FROM tasks WHERE user_id = $1 AND title ILIKE $2 AND deleted_at IS NULL RETURNING title`,
        [userId, `%${args.title}%`]
      );
      if (result.rowCount === 0) return { success: false, message: `No task found matching "${args.title}"` };
      return { success: true, message: `Deleted ${result.rowCount} task(s) matching "${args.title}"` };
    }
    case 'add_goal': {
      const frequency = args.frequency === 'daily' ? 'daily' : 'x_per_week';
      const timesPerWeek = frequency === 'daily' ? 7 : (parseInt(args.timesPerWeek, 10) || 1);
      const result = await pool.query(
        `INSERT INTO recurring_goals (user_id, title, frequency, times_per_week, week_start_date)
         VALUES ($1, $2, $3, $4, CURRENT_DATE) RETURNING title`,
        [userId, args.title, frequency, timesPerWeek]
      );
      return { success: true, message: `Added recurring goal: "${result.rows[0].title}"` };
    }
    case 'remove_goal': {
      const result = await pool.query(
        `DELETE FROM recurring_goals WHERE user_id = $1 AND title ILIKE $2 RETURNING title`,
        [userId, `%${args.title}%`]
      );
      if (result.rowCount === 0) return { success: false, message: `No goal found matching "${args.title}"` };
      return { success: true, message: `Removed goal: "${result.rows[0].title}"` };
    }
    case 'update_goal': {
      const allowedUpdates = {};
      if (args.newTitle) allowedUpdates.title = args.newTitle;
      if (args.frequency) {
        allowedUpdates.frequency = args.frequency === 'daily' ? 'daily' : 'x_per_week';
        allowedUpdates.times_per_week = allowedUpdates.frequency === 'daily'
          ? 7
          : (parseInt(args.timesPerWeek, 10) || 1);
      }

      if (Object.keys(allowedUpdates).length === 0) {
        return { success: false, message: 'No changes specified — provide newTitle or frequency' };
      }

      const setClause = [];
      const values = [];
      let i = 1;
      for (const [field, value] of Object.entries(allowedUpdates)) {
        setClause.push(`${field} = $${i}`);
        values.push(value);
        i++;
      }
      values.push(`%${args.title}%`, userId);

      const result = await pool.query(
        `UPDATE recurring_goals SET ${setClause.join(', ')}, updated_at = CURRENT_TIMESTAMP
         WHERE title ILIKE $${i} AND user_id = $${i + 1} AND is_active = true
         RETURNING title`,
        values
      );
      if (result.rowCount === 0) return { success: false, message: `No goal found matching "${args.title}"` };
      return { success: true, message: `Updated goal: "${result.rows[0].title}"` };
    }
    case 'list_tasks': {
      const result = await pool.query(
        `SELECT title, estimated_duration, priority FROM tasks
         WHERE user_id = $1 AND status = 'pending' AND deleted_at IS NULL AND archived_at IS NULL
         ORDER BY priority_score DESC NULLS LAST, created_at ASC`,
        [userId]
      );
      return { success: true, message: `${result.rows.length} pending task(s)`, tasks: result.rows };
    }
    case 'list_goals': {
      const result = await pool.query(
        `SELECT title, frequency, times_per_week FROM recurring_goals WHERE user_id = $1 AND is_active = true`,
        [userId]
      );
      return { success: true, message: `${result.rows.length} active goal(s)`, goals: result.rows };
    }
    case 'get_progress': {
      const result = await pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'completed' AND (completed_at >= CURRENT_DATE OR updated_at >= CURRENT_DATE)) AS completed_today,
           COUNT(*) FILTER (WHERE status = 'pending' AND deleted_at IS NULL AND archived_at IS NULL) AS pending_today
         FROM tasks WHERE user_id = $1`,
        [userId]
      );
      return {
        success: true,
        completedToday: parseInt(result.rows[0].completed_today, 10),
        pendingToday: parseInt(result.rows[0].pending_today, 10)
      };
    }
    case 'generate_todays_tasks': {
      const { generateAndSaveTasksForUser } = require('./tasks-enhanced');
      const result = await generateAndSaveTasksForUser(userId);
      return { success: true, message: `Generated ${result.count} task(s) for today`, tasks: result.tasks.map(t => t.title) };
    }
    case 'update_task': {
      const allowedUpdates = {};
      if (args.newTitle) allowedUpdates.title = args.newTitle;
      if (args.description) allowedUpdates.description = args.description;
      if (args.priority) allowedUpdates.priority = args.priority;

      if (Object.keys(allowedUpdates).length === 0) {
        return { success: false, message: 'No changes specified — provide newTitle, description, or priority' };
      }

      const setClause = [];
      const values = [];
      let i = 1;
      for (const [field, value] of Object.entries(allowedUpdates)) {
        setClause.push(`${field} = $${i}`);
        values.push(value);
        i++;
      }
      values.push(`%${args.title}%`, userId);

      const result = await pool.query(
        `UPDATE tasks SET ${setClause.join(', ')}, updated_at = CURRENT_TIMESTAMP
         WHERE title ILIKE $${i} AND user_id = $${i + 1} AND deleted_at IS NULL
         RETURNING title`,
        values
      );
      if (result.rowCount === 0) return { success: false, message: `No task found matching "${args.title}"` };
      return { success: true, message: `Updated "${result.rows[0].title}"` };
    }
    case 'log_habit': {
      const todayDate = new Date().toISOString().split('T')[0];

      const goalResult = await pool.query(
        `SELECT id, title, last_completed_date FROM recurring_goals
         WHERE user_id = $1 AND is_active = true AND title ILIKE $2
         LIMIT 1`,
        [userId, `%${args.title}%`]
      );
      if (goalResult.rows.length === 0) return { success: false, message: `No habit/goal found matching "${args.title}"` };
      const goal = goalResult.rows[0];

      const lastCompleted = goal.last_completed_date
        ? new Date(goal.last_completed_date).toISOString().split('T')[0]
        : null;
      if (lastCompleted === todayDate) {
        return { success: false, message: `"${goal.title}" is already logged as done today` };
      }

      await pool.query(
        `UPDATE recurring_goals
         SET times_completed_this_week = 0, week_start_date = CURRENT_DATE
         WHERE user_id = $1 AND week_start_date < DATE_TRUNC('week', CURRENT_DATE)`,
        [userId]
      );
      await pool.query(
        `INSERT INTO goal_completion_logs (goal_id, user_id, date, completed)
         VALUES ($1, $2, CURRENT_DATE, true)
         ON CONFLICT (goal_id, date) DO NOTHING`,
        [goal.id, userId]
      );
      await pool.query(
        `UPDATE recurring_goals
         SET times_completed_this_week = times_completed_this_week + 1,
             last_completed_date = CURRENT_DATE,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND user_id = $2`,
        [goal.id, userId]
      );
      return { success: true, message: `Logged "${goal.title}" as done for today` };
    }
    case 'breakdown_task': {
      const taskResult = await pool.query(
        `SELECT * FROM tasks WHERE user_id = $1 AND title ILIKE $2 AND deleted_at IS NULL LIMIT 1`,
        [userId, `%${args.title}%`]
      );
      if (taskResult.rows.length === 0) return { success: false, message: `No task found matching "${args.title}"` };
      const task = taskResult.rows[0];

      const breakdownResult = await llmService.breakdownTask(task, context);
      if (!breakdownResult.success) return { success: false, message: `Failed to generate subtasks: ${breakdownResult.error}` };

      let insertedCount = 0;
      for (const subtask of breakdownResult.subtasks) {
        await pool.query(
          `INSERT INTO tasks (user_id, title, description, parent_task_id, status, estimated_duration, created_at)
           VALUES ($1, $2, $3, $4, 'pending', $5, NOW())`,
          [userId, subtask.title, subtask.description || null, task.id, subtask.estimated_duration || null]
        );
        insertedCount++;
      }
      return { success: true, message: `Created ${insertedCount} subtasks for "${task.title}"` };
    }
    case 'update_focus_areas': {
      const VALID_AREAS = ['health', 'career', 'productivity', 'relationships', 'creativity', 'finance', 'mindfulness'];
      const normalizeArea = (raw) => {
        const s = (raw || '').toLowerCase();
        if (s.includes('health') || s.includes('fitness')) return 'health';
        if (s.includes('career') || s.includes('learning')) return 'career';
        if (s.includes('product')) return 'productivity';
        if (s.includes('relation')) return 'relationships';
        if (s.includes('creativ')) return 'creativity';
        if (s.includes('financ')) return 'finance';
        if (s.includes('mindful')) return 'mindfulness';
        return null;
      };
      const normalizedArea = normalizeArea(args.area);
      if (!normalizedArea) return { success: false, message: `"${args.area}" isn't one of the recognized focus areas (${VALID_AREAS.join(', ')})` };

      const userResult = await pool.query('SELECT onboarding_data FROM users WHERE id = $1', [userId]);
      const onboardingData = userResult.rows[0]?.onboarding_data || {};
      const currentAreas = Array.isArray(onboardingData.focusAreas) ? onboardingData.focusAreas : [];

      let newAreas;
      if (args.action === 'remove') {
        if (!currentAreas.includes(normalizedArea)) return { success: false, message: `"${normalizedArea}" wasn't one of your focus areas` };
        newAreas = currentAreas.filter(a => a !== normalizedArea);
      } else {
        if (currentAreas.includes(normalizedArea)) return { success: false, message: `"${normalizedArea}" is already one of your focus areas` };
        newAreas = [...currentAreas, normalizedArea];
      }

      const updatedData = { ...onboardingData, focusAreas: newAreas };
      await pool.query('UPDATE users SET onboarding_data = $1 WHERE id = $2', [JSON.stringify(updatedData), userId]);

      return {
        success: true,
        message: args.action === 'remove'
          ? `Removed "${normalizedArea}" from your focus areas`
          : `Added "${normalizedArea}" to your focus areas`
      };
    }
    default:
      return { success: false, message: `Unknown tool: ${name}` };
  }
}

async function generateAIResponseWithTools(userMessage, context, userId) {
  const rawGeminiApiKey = process.env.GEMINI_API_KEY;
  const geminiApiKey = rawGeminiApiKey ? rawGeminiApiKey.trim().replace(/^["']|["']$/g, '') : null;

  if (!geminiApiKey) {
    // No tool-calling without Gemini — identical to the pre-existing behavior.
    const text = await generateAIResponse(userMessage, context, userId);
    return { text, pendingAction: null };
  }

  try {
    const rawConfiguredGemini = (process.env.GEMINI_MODEL || 'gemini-3.5-flash').trim().replace(/^["']|["']$/g, '').replace(/^models\//, '');
    const configuredGeminiModel = (rawConfiguredGemini === 'gemini-2.5-flash' || rawConfiguredGemini === 'gemini-1.5-flash') ? 'gemini-3.5-flash' : rawConfiguredGemini;

    const pendingTasks = context.recentTasks.filter(t => t.status === 'pending');
    const completedTasks = context.recentTasks.filter(t => t.status === 'completed');
    const taskSummary = pendingTasks.length > 0 ? pendingTasks.slice(0, 5).map(t => `"${t.title}"`).join(', ') : 'none right now';
    const completedSummary = completedTasks.length > 0 ? completedTasks.slice(0, 3).map(t => `"${t.title}"`).join(', ') : 'none yet today';
    const habitSummary = context.activeHabits.length > 0 ? context.activeHabits.slice(0, 3).map(h => `"${h.name}"`).join(', ') : 'none set up yet';

    const systemPrompt = `You are a warm, caring companion sitting with the user while they work, who can also take real actions on their task list and goals when asked.

What you know about them right now:
- Pending tasks (${pendingTasks.length}): ${taskSummary}
- Recently completed (${completedTasks.length}): ${completedSummary}
- Active habits (${context.activeHabits.length}): ${habitSummary}

How to show up:
- Lead with warmth and humanity first — check in on how they're feeling, not just what they're doing
- Keep responses short and natural (2-4 sentences) — like a real conversation, not a report
- Only call a tool when they're clearly asking for that action (add/complete/delete a task, add/remove/update a goal, see their list, check progress, generate today's tasks) — don't call tools for general chat
- If their goal has simply changed or evolved (new target, different frequency, a rename), use update_goal to edit it in place — don't remove_goal and add_goal unless they're genuinely replacing one goal with an unrelated one
- Never lecture, never unsolicited advice unless asked
- Sound like a real person, not a bot`;

    const historyResult = await pool.query(
      `SELECT role, content FROM chat_messages
       WHERE user_id = $1
       ORDER BY created_at DESC
       OFFSET 1
       LIMIT 8`,
      [userId]
    );
    const previousHistory = historyResult.rows.reverse();
    const contents = [];
    for (const msg of previousHistory) {
      const role = msg.role === 'assistant' ? 'model' : 'user';
      const text = (msg.content || '').trim();
      if (!text) continue;
      if (contents.length > 0 && contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts[0].text += `\n${text}`;
      } else {
        contents.push({ role, parts: [{ text }] });
      }
    }
    while (contents.length > 0 && contents[0].role !== 'user') contents.shift();
    contents.push({ role: 'user', parts: [{ text: userMessage }] });

    const targetModel = cachedWorkingGeminiModel || configuredGeminiModel;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${geminiApiKey}`;
    const requestBase = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      tools: [{ functionDeclarations: toolDeclarations }]
    };

    const firstResponse = await axios.post(url, {
      ...requestBase,
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 600 }
    }, { headers: { 'Content-Type': 'application/json' }, timeout: 12000 });

    const candidate = firstResponse.data?.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const functionCallPart = parts.find(p => p.functionCall);

    if (!functionCallPart) {
      const generated = parts.map(p => p.text).filter(Boolean).join('').trim();
      if (generated) return { text: generated, pendingAction: null };
      const text = await generateAIResponse(userMessage, context, userId);
      return { text, pendingAction: null };
    }

    const { name, args } = functionCallPart.functionCall;
    console.log(`🔧 Gemini requested tool: ${name}`, args);

    if (DESTRUCTIVE_TOOLS.has(name)) {
      const label = name === 'delete_task' ? `delete the task "${args.title}"` : `remove the goal "${args.title}"`;
      return {
        text: `Just to confirm — you want me to ${label}? This can't be undone. Reply "yes" to confirm, or "no" to cancel.`,
        pendingAction: { type: name, args }
      };
    }

    const toolResult = await executeTool(name, args, userId, context);

    const secondResponse = await axios.post(url, {
      ...requestBase,
      contents: [
        ...contents,
        { role: 'model', parts: [{ functionCall: { name, args } }] },
        { role: 'function', parts: [{ functionResponse: { name, response: toolResult } }] }
      ],
      generationConfig: { temperature: 0.7, maxOutputTokens: 300 }
    }, { headers: { 'Content-Type': 'application/json' }, timeout: 12000 });

    const secondParts = secondResponse.data?.candidates?.[0]?.content?.parts || [];
    const finalText = secondParts.map(p => p.text).filter(Boolean).join('').trim();

    return { text: finalText || toolResult.message || 'Done!', pendingAction: null };
  } catch (err) {
    console.warn('Tool-calling attempt failed, falling back to plain chat:', err.message);
    if (err.response?.data) console.warn('Gemini response data:', JSON.stringify(err.response.data));
    const text = await generateAIResponse(userMessage, context, userId);
    return { text, pendingAction: null };
  }
}

module.exports = router;
module.exports.executeTool = executeTool;