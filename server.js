// server.js — Decision Room Express server

require('dotenv').config();

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { converse, converseStream } = require('./bedrock');
const { PANEL_MEMBERS, getQuestionPrompt, getDiscussionPrompt, getEvaluationPrompt } = require('./prompts');
const { synthesizeSpeech } = require('./polly');

const app = express();
const PORT = process.env.PORT || 8080;

app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

// In-memory session store
const sessions = new Map();

// ---------- API Routes ----------

// POST /api/session — Create a new session with the user's presentation
app.post('/api/session', (req, res) => {
    const { presentation } = req.body;

    if (!presentation || !presentation.trim()) {
        return res.status(400).json({ error: 'Presentation text is required.' });
    }

    const session = {
        id: uuidv4(),
        presentation: presentation.trim(),
        qaHistory: [],
        questionIndex: 0,
        stage: 'qa'
    };

    sessions.set(session.id, session);

    res.json({
        sessionId: session.id,
        panelMembers: PANEL_MEMBERS.map(m => ({
            id: m.id,
            name: m.name,
            role: m.role,
            title: m.title,
            color: m.color,
            description: m.description
        })),
        message: 'Presentation received. The panel is ready for Q&A.'
    });
});

// POST /api/question — Get the next panel member question
app.post('/api/question', async (req, res) => {
    const { sessionId } = req.body;
    const session = sessions.get(sessionId);

    if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
    }

    if (session.stage !== 'qa') {
        return res.status(400).json({ error: 'Session is not in Q&A stage.' });
    }

    // Round-robin through panel members
    const memberIndex = session.questionIndex % PANEL_MEMBERS.length;
    const member = PANEL_MEMBERS[memberIndex];
    session.questionIndex++;

    try {
        const prompt = getQuestionPrompt(member, session.presentation, session.qaHistory);
        const question = await converse(prompt.system, prompt.userMessage);

        // Strip leading/trailing quotes if the model added them anyway
        const cleanQuestion = question.trim().replace(/^["']|["']$/g, '');

        // Save the question to history so the next prompt has context
        session.qaHistory.push({
            role: member.name,
            text: cleanQuestion
        });

        res.json({
            memberId: member.id,
            memberName: member.name,
            memberRole: member.role,
            memberColor: member.color,
            question: cleanQuestion
        });
    } catch (err) {
        console.error('Error generating question:', err);
        res.status(500).json({ error: 'Failed to generate question.' });
    }
});

// POST /api/answer — Submit the user's answer to a question
app.post('/api/answer', (req, res) => {
    const { sessionId, memberId, question, answer } = req.body;
    const session = sessions.get(sessionId);

    if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
    }

    if (!answer || !answer.trim()) {
        return res.status(400).json({ error: 'Answer is required.' });
    }

    const member = PANEL_MEMBERS.find(m => m.id === memberId);
    session.qaHistory.push({
        role: 'Candidate',
        text: answer.trim()
    });

    res.json({ ok: true, qaCount: session.qaHistory.length });
});


// POST /api/discussion — Stream the closed-door panel discussion via SSE
app.post('/api/discussion', async (req, res) => {
    const { sessionId } = req.body;
    const session = sessions.get(sessionId);

    if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
    }

    session.stage = 'discussion';

    // Set up SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const prompt = getDiscussionPrompt(session.presentation, session.qaHistory);

    try {
        await converseStream(prompt.system, prompt.userMessage, (chunk) => {
            res.write(`data: ${JSON.stringify({ text: chunk })}\n\n`);
        });

        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
    } catch (err) {
        console.error('Error streaming discussion:', err);
        res.write(`data: ${JSON.stringify({ error: 'Failed to generate discussion.' })}\n\n`);
        res.end();
    }
});

// POST /api/speak — Synthesize speech for a panel member via Amazon Polly
app.post('/api/speak', async (req, res) => {
    const { text, memberId } = req.body;

    if (!text || !text.trim()) {
        return res.status(400).json({ error: 'Text is required.' });
    }

    try {
        const audioBuffer = await synthesizeSpeech(text.trim(), memberId);
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Length', audioBuffer.length);
        res.send(audioBuffer);
    } catch (err) {
        console.error('Error synthesizing speech:', err);
        res.status(500).json({ error: 'Failed to synthesize speech.' });
    }
});

// POST /api/evaluate — Generate decision metrics
app.post('/api/evaluate', async (req, res) => {
    const { sessionId } = req.body;
    const session = sessions.get(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found.' });

    try {
        const prompt = getEvaluationPrompt(session.presentation, session.qaHistory);
        const reply = await converse(prompt.system, prompt.userMessage);

        let jsonStr = reply.trim();
        // Clean up markdown formatting if present
        if (jsonStr.startsWith('```json')) {
            jsonStr = jsonStr.substring(7);
        } else if (jsonStr.startsWith('```')) {
            jsonStr = jsonStr.substring(3);
        }
        if (jsonStr.endsWith('```')) {
            jsonStr = jsonStr.substring(0, jsonStr.length - 3);
        }

        const metrics = JSON.parse(jsonStr.trim());
        res.json(metrics);
    } catch (err) {
        console.error('Error evaluating metrics:', err);
        res.status(500).json({ error: 'Failed to evaluate metrics.' });
    }
});

// ---------- Start Server ----------

app.listen(PORT, () => {
    console.log(`Decision Room server running on port ${PORT}`);
    console.log(`Open http://localhost:${PORT} in your browser`);
});
