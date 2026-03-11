// app.js — Decision Room client-side logic v3
// Voice input, face video avatars, paced deliberation with playback, metrics

(function () {
    'use strict';

    // ---------- State ----------
    const state = {
        sessionId: null,
        stage: 'presentation',
        currentQuestion: null,
        qaCount: 0,
        isLoading: false,
        recognition: null,
        isRecording: false,
        activeRecordingTarget: null,

        // Deliberation playback state
        discussionMessages: [],
        currentMsgIndex: -1,


        activeMemberId: null
    };

    // Member data with video paths — gender-matched
    const MEMBERS = {
        hiring_manager: { name: 'Sarah Chen', initials: 'SC', color: '#3b82f6', video: 'faces/nautral_asian_woman.mp4' },
        skip_level: { name: 'David Park', initials: 'DP', color: '#f59e0b', video: 'faces/nautral_russian_man.mp4' },
        peer: { name: 'Marcus Thompson', initials: 'MT', color: '#10b981', video: 'faces/nautral_black_man.mp4' },
        direct_report: { name: 'Emily Parker', initials: 'EP', color: '#f43f5e', video: 'faces/nautral_white_woman.mp4' }
    };

    // ---------- DOM ----------
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    const els = {
        presentationInput: $('#presentation-input'),
        charCount: $('#char-count'),
        btnSubmitPresentation: $('#btn-submit-presentation'),
        btnMicPresentation: $('#btn-mic-presentation'),
        micStatusPresentation: $('#mic-status-presentation'),

        qaConversation: $('#qa-conversation'),
        qaInputArea: $('#qa-input-area'),
        qaMicStatus: $('#qa-mic-status'),
        qaTextInput: $('#qa-text-input'),
        btnSubmitQa: $('#btn-submit-qa'),
        btnNextQuestion: $('#btn-next-question'),
        btnEndQa: $('#btn-end-qa'),
        btnMicQa: $('#btn-mic-qa'),
        qaFlowControls: $('#qa-flow-controls'),

        discussionConversation: $('#discussion-conversation'),
        discussionStatus: $('#discussion-status'),
        metricsPanel: $('#metrics-panel'),
        panelBar: $('#panel-bar'),

        btnRestart: $('#btn-restart'),
        panelMembers: $$('.panel-member'),
        stageSteps: $$('.stage-step'),
        stages: $$('.stage')
    };

    // ---------- Web Speech API ----------
    function initSpeechRecognition() {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            if (els.btnMicPresentation) els.btnMicPresentation.style.display = 'none';
            if (els.btnMicQa) els.btnMicQa.style.display = 'none';
            return;
        }

        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        let finalTranscript = '';

        recognition.onresult = (event) => {
            let interimTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const transcript = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                    state.finalTranscript += transcript + ' ';
                } else {
                    interimTranscript += transcript;
                }
            }

            if (state.activeRecordingTarget === 'presentation') {
                els.presentationInput.value = state.finalTranscript + interimTranscript;
                updateCharCount();
            } else if (state.activeRecordingTarget === 'qa') {
                els.qaTextInput.value = state.finalTranscript + interimTranscript;
                updateQaSubmitState();
            }
        };

        recognition.onend = () => {
            if (state.isRecording) {
                try { recognition.start(); } catch (e) { /* ignore */ }
            }
        };

        recognition.onerror = (event) => {
            if (event.error === 'not-allowed') {
                alert('Microphone permission denied.');
                stopRecording();
            }
        };

        state.recognition = recognition;
    }

    async function startRecording(target) {
        state.isRecording = true;
        state.activeRecordingTarget = target;
        state.finalTranscript = '';

        if (target === 'qa') {
            els.qaTextInput.value = '';
            els.qaTextInput.style.height = 'auto';
            updateQaSubmitState();
            if (els.qaMicStatus) {
                els.qaMicStatus.textContent = 'Listening...';
                els.qaMicStatus.style.display = 'block';
            }
        }

        try { if (state.recognition) state.recognition.start(); } catch (e) { /* already started */ }
        updateMicUI(target, true);
    }

    async function stopRecording() {
        if (!state.isRecording) return;
        const target = state.activeRecordingTarget;
        state.isRecording = false;

        try { if (state.recognition) state.recognition.stop(); } catch (e) { /* ignore */ }



        state.activeRecordingTarget = null;
        if (target) updateMicUI(target, false);
    }

    function updateMicUI(target, isRecording) {
        if (target === 'presentation') {
            els.btnMicPresentation.classList.toggle('recording', isRecording);
            els.btnMicPresentation.querySelector('.mic-label').textContent = isRecording ? 'Stop' : 'Speak';
            els.micStatusPresentation.style.display = isRecording ? 'flex' : 'none';
        } else if (target === 'qa') {
            els.btnMicQa.classList.toggle('recording', isRecording);
            if (!isRecording && els.qaMicStatus) {
                els.qaMicStatus.style.display = 'none';
            }
        }
    }

    // ---------- Amazon Polly TTS ----------
    let currentAudio = null;

    async function speakText(text, memberId) {
        if (currentAudio) { currentAudio.pause(); currentAudio = null; }

        try {
            const res = await fetch('/api/speak', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text, memberId })
            });

            if (!res.ok) { console.warn('Polly TTS failed'); return; }

            const audioBlob = await res.blob();
            const audioUrl = URL.createObjectURL(audioBlob);
            const audio = new Audio(audioUrl);
            currentAudio = audio;

            return new Promise((resolve) => {
                audio.onended = () => { URL.revokeObjectURL(audioUrl); currentAudio = null; resolve(); };
                audio.onerror = () => { URL.revokeObjectURL(audioUrl); currentAudio = null; resolve(); };
                audio.play().catch(() => resolve());
            });
        } catch (err) {
            console.warn('TTS error:', err);
        }
    }

    function stopSpeaking() {
        if (currentAudio) { currentAudio.pause(); currentAudio = null; }
    }

    // ---------- API Client ----------
    const api = {
        async createSession(presentation) {
            const res = await fetch('/api/session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ presentation })
            });
            if (!res.ok) throw new Error((await res.json()).error);
            return res.json();
        },

        async getQuestion(sessionId) {
            const res = await fetch('/api/question', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId })
            });
            if (!res.ok) throw new Error((await res.json()).error);
            return res.json();
        },

        async submitAnswer(sessionId, memberId, answer) {
            const res = await fetch('/api/answer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId, memberId, answer })
            });
            if (!res.ok) throw new Error((await res.json()).error);
            return res.json();
        },

        streamDiscussion(sessionId, onChunk, onDone, onError) {
            fetch('/api/discussion', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId })
            }).then(async (res) => {
                if (!res.ok) { onError(new Error('Failed to start discussion')); return; }

                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop();
                    for (const line of lines) {
                        if (line.startsWith('data: ')) {
                            try {
                                const data = JSON.parse(line.slice(6));
                                if (data.done) onDone();
                                else if (data.error) onError(new Error(data.error));
                                else if (data.text) onChunk(data.text);
                            } catch (e) { /* skip */ }
                        }
                    }
                }
                if (buffer.startsWith('data: ')) {
                    try { const d = JSON.parse(buffer.slice(6)); if (d.done) onDone(); } catch (e) { /* */ }
                }
            }).catch(onError);
        },

        async evaluate(sessionId) {
            const res = await fetch('/api/evaluate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId })
            });
            if (!res.ok) throw new Error('Evaluation failed');
            return res.json();
        }
    };

    // ---------- Stage Management ----------
    function switchStage(newStage) {
        state.stage = newStage;
        stopRecording();

        els.stages.forEach(s => s.classList.remove('active'));
        $(`#stage-${newStage}`).classList.add('active');

        const stageOrder = ['presentation', 'qa', 'discussion'];
        const currentIdx = stageOrder.indexOf(newStage);
        els.stageSteps.forEach((step, i) => {
            step.classList.remove('active', 'completed');
            if (i === currentIdx) step.classList.add('active');
            else if (i < currentIdx) step.classList.add('completed');
        });

        if (newStage === 'presentation') setPanelState('listening');
        else setPanelState('');

        if (newStage === 'discussion') {
            if (els.panelBar) els.panelBar.style.display = 'none';
        } else {
            if (els.panelBar) els.panelBar.style.display = 'flex';
        }

        els.btnRestart.style.display = (newStage !== 'presentation') ? 'inline-flex' : 'none';
    }

    function setPanelState(cls) {
        els.panelMembers.forEach(pm => {
            pm.classList.remove('listening', 'speaking');
            if (cls) pm.classList.add(cls);
        });
    }

    function highlightMember(memberId) {
        els.panelMembers.forEach(pm => {
            pm.classList.remove('speaking');
            if (pm.dataset.member === memberId) pm.classList.add('speaking');
        });
    }

    // ---------- Presentation Stage ----------
    function updateCharCount() {
        const len = els.presentationInput.value.trim().length;
        els.charCount.textContent = len;
        els.btnSubmitPresentation.disabled = len < 10;
    }

    function initPresentation() {
        els.presentationInput.addEventListener('input', updateCharCount);
        els.btnMicPresentation.addEventListener('click', () => {
            if (state.isRecording && state.activeRecordingTarget === 'presentation') stopRecording();
            else startRecording('presentation');
        });

        els.btnSubmitPresentation.addEventListener('click', async () => {
            if (state.isLoading) return;
            const text = els.presentationInput.value.trim();
            if (text.length < 10) return;

            stopRecording();
            state.isLoading = true;
            els.btnSubmitPresentation.disabled = true;
            els.btnSubmitPresentation.innerHTML = '<span class="loading-spinner">Submitting to panel...</span>';

            try {
                const result = await api.createSession(text);
                state.sessionId = result.sessionId;
                switchStage('qa');
                state.isLoading = false; // Reset so requestNextQuestion can run
                await requestNextQuestion();
            } catch (err) {
                alert('Error: ' + err.message);
                els.btnSubmitPresentation.disabled = false;
                els.btnSubmitPresentation.innerHTML = '<span>Submit to Panel</span>';
                state.isLoading = false;
            }
        });
    }

    // ---------- Q&A Stage — Socket.IO Nova Sonic ----------
    function initQA() {
        els.btnNextQuestion.addEventListener('click', () => {
            if (!state.isLoading) requestNextQuestion();
        });

        els.btnMicQa.addEventListener('click', () => {
            if (state.isLoading) return;
            if (state.isRecording && state.activeRecordingTarget === 'qa') {
                stopRecording();
            } else {
                startRecording('qa');
            }
        });

        els.btnEndQa.addEventListener('click', () => {
            if (state.qaCount === 0) {
                if (!confirm('No questions answered. Skip to deliberation?')) return;
            }
            stopRecording();
            startDiscussion();
        });

        els.btnSubmitQa.addEventListener('click', async () => {
            if (state.isLoading) return;
            const text = els.qaTextInput.value.trim();
            if (!text) return;

            stopRecording();
            state.isLoading = true;
            els.btnSubmitQa.disabled = true;
            els.btnSubmitQa.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="animation: spin 1s linear infinite;">
                    <path d="M21 12a9 9 0 1 1-6.219-8.56"></path>
                </svg>
            `;

            try {
                await api.submitAnswer(state.sessionId, state.activeMemberId, text);
                addQAMessage('answer', 'You', '', '', text);
                els.qaTextInput.value = '';
                els.qaTextInput.style.height = 'auto'; // reset height
                els.qaFlowControls.style.display = 'flex';
                updateQaSubmitState();
                state.qaCount++;

                // Reset loading state BEFORE requesting next question,
                // otherwise requestNextQuestion() bails out early!
                state.isLoading = false;

                // Fetch next question
                await requestNextQuestion();
            } catch (err) {
                alert('Error submitting answer: ' + err.message);
                els.btnSubmitQa.disabled = false;
                els.btnSubmitQa.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13"/>
                  <polygon points="22 2 15 22 11 13 2 9 22 2"/>
                </svg>
                `;
                state.isLoading = false;
            }
        });

        els.qaTextInput.addEventListener('input', () => {
            // Auto-resize textarea
            els.qaTextInput.style.height = 'auto';
            els.qaTextInput.style.height = (els.qaTextInput.scrollHeight) + 'px';
            updateQaSubmitState();
        });

        // Allow enter to submit (if not holding shift)
        els.qaTextInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!els.btnSubmitQa.disabled) {
                    els.btnSubmitQa.click();
                }
            }
        });
    }

    function updateQaSubmitState() {
        const len = els.qaTextInput.value.trim().length;
        els.btnSubmitQa.disabled = len === 0;
    }

    // Request next question via REST API
    async function requestNextQuestion() {
        if (state.isLoading) return;
        state.isLoading = true;
        els.btnNextQuestion.disabled = true;
        els.btnNextQuestion.innerHTML = '<span class="loading-spinner">Thinking...</span>';
        els.qaInputArea.style.display = 'none';
        els.qaFlowControls.style.display = 'none';

        try {
            const data = await api.getQuestion(state.sessionId);
            state.activeMemberId = data.memberId;
            highlightMember(data.memberId);

            addQAMessage('question', data.memberName, data.memberRole, data.memberColor, data.question, data.memberId);

            // Speak the question text via Polly TTS
            await speakText(data.question, data.memberId);

            // Show input area for user response, hide flow controls
            els.qaInputArea.style.display = 'block';
            els.qaFlowControls.style.display = 'none';
            els.btnSubmitQa.disabled = true;
            els.btnSubmitQa.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13"/>
                  <polygon points="22 2 15 22 11 13 2 9 22 2"/>
                </svg>
            `;
            els.qaTextInput.focus();

            // Reset next question button for the NEXT time it's shown
            els.btnNextQuestion.disabled = false;
            els.btnNextQuestion.innerHTML = '<span>Ask Next Question</span>';
            state.isLoading = false;
        } catch (err) {
            console.error('Error fetching question:', err);
            alert('Failed to get question: ' + err.message);
            // If there's an error, bring back the flow controls so they aren't stuck
            els.qaFlowControls.style.display = 'flex';
            state.isLoading = false;
            els.btnNextQuestion.disabled = false;
            els.btnNextQuestion.innerHTML = '<span>Ask Next Question</span>';
        }
    }

    function addQAMessage(type, senderName, senderRole, senderColor, text, memberId) {
        const startMsg = els.qaConversation.querySelector('.qa-start-message');
        if (startMsg) startMsg.remove();
        const member = memberId ? MEMBERS[memberId] : null;
        const avatarHTML = member
            ? `<div class="msg-video-avatar" style="--member-color: ${member.color}"><video src="${member.video}" autoplay loop muted playsinline></video></div>`
            : `<div class="msg-user-avatar">You</div>`;

        const div = document.createElement('div');
        div.className = `qa-message ${type}`;
        div.innerHTML = `
      ${avatarHTML}
      <div class="msg-content">
        <span class="msg-sender" style="color: ${senderColor || 'var(--text-secondary)'}">${senderName}${senderRole ? ` · ${senderRole}` : ''}</span>
        <div class="msg-bubble">${escapeHtml(text)}</div>
      </div>
    `;
        els.qaConversation.appendChild(div);

        // Use a short timeout to ensure the DOM is fully painted (e.g. video avatars) before scrolling
        setTimeout(() => {
            els.qaConversation.scrollTo({
                top: els.qaConversation.scrollHeight,
                behavior: 'smooth'
            });
        }, 50);
    }

    // ---------- Discussion Stage — Paced Reveal + Playback Controls ----------
    function startDiscussion() {
        switchStage('discussion');
        document.body.classList.add('deliberation-active');
        els.discussionStatus.classList.remove('done');
        els.discussionConversation.innerHTML = '';
        els.metricsPanel.style.display = 'none';
        state.discussionMessages = [];
        state.currentMsgIndex = -1;

        let fullText = '';
        let streamDone = false;

        api.streamDiscussion(
            state.sessionId,
            (chunk) => { fullText += chunk; },
            () => { streamDone = true; },
            (err) => {
                console.error('Discussion error:', err);
                els.discussionStatus.innerHTML = `<span style="color: var(--accent-rose)">Error: ${err.message}</span>`;
            }
        );

        const checkInterval = setInterval(() => {
            if (streamDone) {
                clearInterval(checkInterval);
                state.discussionMessages = parseDiscussion(fullText);
                els.discussionStatus.classList.add('done');
                // Start sequential reveal
                revealNext();
                // Fetch evaluation metrics in background
                fetchMetrics();
            }
        }, 500);
    }

    function parseDiscussion(fullText) {
        const lines = fullText.split('\n').filter(l => l.trim());
        const messages = [];
        let currentMsg = null;

        for (const line of lines) {
            const match = line.match(/^\*\*\[?([^\]\*:]+?)\]?:?\*\*:?\s*(.*)/);
            if (match) {
                if (currentMsg) messages.push(currentMsg);
                currentMsg = { name: match[1].trim(), text: match[2].trim() };
            } else if (currentMsg) {
                currentMsg.text += ' ' + line.trim();
            }
        }
        if (currentMsg) messages.push(currentMsg);
        return messages;
    }

    function resolveMember(name) {
        const member = Object.values(MEMBERS).find(m => name.includes(m.name.split(' ')[0]));
        const memberId = member ? Object.keys(MEMBERS).find(k => MEMBERS[k] === member) : null;
        return { member, memberId };
    }

    function renderMessageAtIndex(index) {
        const msg = state.discussionMessages[index];
        if (!msg) return;
        const { member, memberId } = resolveMember(msg.name);
        const color = member ? member.color : 'var(--text-tertiary)';

        if (memberId) highlightMember(memberId);

        const avatarHTML = member
            ? `<div class="disc-avatar" style="--member-color: ${color}"><video src="${member.video}" autoplay loop muted playsinline></video></div>`
            : '';

        const div = document.createElement('div');
        div.className = 'discussion-message active-speaker';
        div.dataset.index = index;
        div.innerHTML = `
      ${avatarHTML}
      <div class="disc-body">
        <div class="disc-sender" style="color: ${color};">${escapeHtml(msg.name)}</div>
        <div class="disc-text">${escapeHtml(msg.text)}</div>
      </div>
    `;

        els.discussionConversation.appendChild(div);

        // Auto-scroll to this message
        div.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }

    function clearActiveSpeaker() {
        els.discussionConversation.querySelectorAll('.active-speaker').forEach(el => el.classList.remove('active-speaker'));
    }

    function revealNext() {
        const nextIdx = state.currentMsgIndex + 1;
        if (nextIdx >= state.discussionMessages.length) {
            // Done — all revealed
            setPanelState('');
            return;
        }

        clearActiveSpeaker();
        state.currentMsgIndex = nextIdx;
        renderMessageAtIndex(nextIdx);

        // Fixed delay: reveal ~2 lines per second
        setTimeout(() => revealNext(), 500);
    }

    // ---------- Metrics ----------
    async function fetchMetrics() {
        try {
            const metrics = await api.evaluate(state.sessionId);
            renderMetrics(metrics);
        } catch (err) {
            console.warn('Metrics fetch failed:', err);
        }
    }

    function renderMetrics(metrics) {
        const memberColors = {
            hiring_manager: '#3b82f6',
            skip_level: '#f59e0b',
            peer: '#10b981',
            direct_report: '#f43f5e'
        };

        const memberShortNames = {
            hiring_manager: 'Sarah',
            skip_level: 'David',
            peer: 'Marcus',
            direct_report: 'Emily'
        };

        function populateBars(containerId, metricData) {
            const el = $(`#${containerId}`);
            if (!el) return;
            el.innerHTML = '';
            for (const [id, score] of Object.entries(metricData || {})) {
                el.innerHTML += `
        <div class="metric-bar-row">
          <span class="metric-bar-name">${memberShortNames[id] || id}</span>
          <div class="metric-bar-track">
            <div class="metric-bar-fill" style="background: ${memberColors[id]}; width: 0;" data-target="${score}"></div>
          </div>
          <span class="metric-bar-value">${score}%</span>
        </div>`;
            }
        }

        // Promotion Confidence
        populateBars('metric-confidence', metrics.confidence);

        // Strategic Leadership
        populateBars('metric-strategic-leadership', metrics.strategic_leadership);

        // Execution Ownership
        populateBars('metric-execution-ownership', metrics.execution_ownership);

        // Decision Momentum
        const momFill = $('#momentum-fill');
        const momLabel = $('#momentum-label');
        if (momFill && momLabel) {
            momFill.dataset.target = metrics.momentum || 0;
            momLabel.textContent = (metrics.momentum || 0) + '%';
        }

        // Consensus Gap
        const gapFill = $('#consensus-gap-fill');
        const gapLabel = $('#consensus-gap-label');
        if (gapFill && gapLabel) {
            gapFill.dataset.target = metrics.consensus_gap || 0;
            gapLabel.textContent = (metrics.consensus_gap || 0) + '%';
        }

        // Show panel
        els.metricsPanel.style.display = 'grid';

        // Animate bars
        requestAnimationFrame(() => {
            setTimeout(() => {
                els.metricsPanel.querySelectorAll('.metric-bar-fill[data-target]').forEach(bar => {
                    bar.style.width = bar.dataset.target + '%';
                });
                els.metricsPanel.querySelectorAll('.alignment-bar-fill[data-target]').forEach(bar => {
                    bar.style.width = bar.dataset.target + '%';
                });
            }, 100);
        });
    }

    // ---------- Restart ----------
    function initRestart() {
        els.btnRestart.addEventListener('click', (e) => {
            e.preventDefault();
            stopSpeaking();
            location.reload();
        });
    }

    // ---------- Utilities ----------
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // ---------- Init ----------
    function init() {
        setPanelState('listening');
        initSpeechRecognition();
        initPresentation();
        initQA();
        initRestart();
    }

    init();
})();
