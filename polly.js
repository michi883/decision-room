// polly.js — Amazon Polly TTS for natural-sounding panel member voices

const { PollyClient, SynthesizeSpeechCommand } = require('@aws-sdk/client-polly');

const client = new PollyClient({
    region: process.env.AWS_REGION || 'us-east-1'
});

// Map each panel member to a distinct Polly neural voice
const VOICE_MAP = {
    hiring_manager: { voiceId: 'Joanna', engine: 'neural' },   // warm female (US) - Sarah Chen
    skip_level: { voiceId: 'Matthew', engine: 'neural' },   // authoritative male (US) - David Park
    peer: { voiceId: 'Joey', engine: 'neural' },      // clear male (US) - Marcus Thompson
    direct_report: { voiceId: 'Salli', engine: 'neural' }      // younger female (US) - Emily Parker
};

/**
 * Synthesize speech from text using Amazon Polly neural voices.
 * Returns an MP3 audio buffer.
 */
async function synthesizeSpeech(text, memberId) {
    const voice = VOICE_MAP[memberId] || VOICE_MAP.hiring_manager;

    const command = new SynthesizeSpeechCommand({
        Text: text,
        OutputFormat: 'mp3',
        VoiceId: voice.voiceId,
        Engine: voice.engine,
        TextType: 'text'
    });

    const response = await client.send(command);

    // Convert the audio stream to a buffer
    const chunks = [];
    for await (const chunk of response.AudioStream) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

module.exports = { synthesizeSpeech, VOICE_MAP };
