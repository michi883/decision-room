const {
    BedrockRuntimeClient,
    ConverseCommand,
    ConverseStreamCommand
} = require('@aws-sdk/client-bedrock-runtime');

const client = new BedrockRuntimeClient({
    region: process.env.AWS_REGION || 'us-east-1'
});

const modelId = process.env.NOVA_MODEL_ID || 'us.amazon.nova-pro-v1:0';

/**
 * Send a single-turn conversation to Nova Pro and return the text response.
 */
async function converse(systemPrompt, userMessage) {
    const command = new ConverseCommand({
        modelId,
        system: [{ text: systemPrompt }],
        messages: [
            { role: 'user', content: [{ text: userMessage }] }
        ],
        inferenceConfig: {
            maxTokens: 1024,
            temperature: 0.8,
            topP: 0.9
        }
    });

    const response = await client.send(command);
    const outputContent = response.output?.message?.content;
    if (outputContent && outputContent.length > 0) {
        return outputContent[0].text;
    }
    throw new Error('No text content in Bedrock response');
}

/**
 * Stream a conversation response via ConverseStream.
 */
async function converseStream(systemPrompt, userMessage, onChunk) {
    const command = new ConverseStreamCommand({
        modelId,
        system: [{ text: systemPrompt }],
        messages: [
            { role: 'user', content: [{ text: userMessage }] }
        ],
        inferenceConfig: {
            maxTokens: 4096,
            temperature: 0.8,
            topP: 0.9
        }
    });

    const response = await client.send(command);
    let fullText = '';

    for await (const event of response.stream) {
        if (event.contentBlockDelta?.delta?.text) {
            const text = event.contentBlockDelta.delta.text;
            fullText += text;
            if (onChunk) onChunk(text);
        }
    }

    return fullText;
}

module.exports = { converse, converseStream };
