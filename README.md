# Decision Room

Decision Room is an interactive web-based simulation where you present a case (e.g., for promotion or a new initiative) to an AI panel, participate in a Q&A session, and then observe their private deliberation and final evaluation metrics. 

The application utilizes **Amazon Bedrock (Nova Pro)** for intelligent conversational agents and deliberation generation, **Amazon Polly** for realistic text-to-speech, and the browser's **Web Speech API** for voice-to-text input.

## Features

- **Voice & Text Input**: Pitch your case using your microphone via the Web Speech API or by typing.
- **Multidisciplinary AI Panel**: Face a diverse panel of AI personas, including:
  - **Sarah Chen**: Hiring Manager (Engineering Director)
  - **David Park**: Future Direct Report (Software Engineer)
  - **Marcus Thompson**: Cross-Team Peer (Senior Engineering Manager)
  - **Emily Parker**: Skip-Level Manager (VP of Engineering)
- **Dynamic Q&A**: Each panel member dynamically generates conversational questions based on your presentation and previous answers using single-turn evaluation.
- **Closed-Door Deliberation**: Watch as the panel discusses your case amongst themselves, with real-time text streaming via Server-Sent Events (SSE).
- **Text-to-Speech**: Hear the panel's questions spoken out loud powered by Amazon Polly Neural voices.
- **Realistic Video Avatars**: Each panelist is represented by a looping, gender-matched video avatar.
- **Evaluation Metrics**: Receive a comprehensive breakdown in a structured JSON format of your performance across five dimensions:
  - Promotion Confidence
  - Strategic Leadership
  - Execution Ownership
  - Decision Momentum
  - Consensus Gap

## Technical Details & Architecture

- **Frontend**: Vanilla HTML5, CSS3, and ES6 JavaScript. No heavyweight framework is used. Uses native `fetch` for REST API communication, a streaming fetch reader to natively process SSE chunks, and `window.SpeechRecognition` for real-time speech-to-text.
- **Backend**: Node.js and Express.js, providing a lightweight REST API and an SSE streaming endpoint. In-memory session tracking (`Map`) is used for rapid state management without the need for an external database.
- **AI/ML Integration**:
  - **Amazon Bedrock Runtime API**: Exclusively uses the **Amazon Nova Pro** (`us.amazon.nova-pro-v1:0`) cross-region inference profile via the `ConverseCommand` and `ConverseStreamCommand` APIs to drive the panel's intelligence and evaluation metrics.
  - **Amazon Polly API**: Transforms generated text questions into `.mp3` audio buffers using realistic Neural TTS voices (e.g., Joanna, Matthew, Joey, Salli).
- **Dependencies**: Clean and minimal dependency tree featuring primarily `@aws-sdk/client-bedrock-runtime`, `@aws-sdk/client-polly`, `express`, `uuid`, and `dotenv`.

## Prerequisites

- Node.js (v22.0.0 or higher)
- AWS Account with access to Amazon Bedrock and Amazon Polly
- Configure AWS credentials that correspond to an IAM role with Bedrock and Polly permissions (e.g., `bedrock:InvokeModel`, `bedrock:InvokeModelWithResponseStream`, `polly:SynthesizeSpeech`).

## Setup and Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/michi883/decision-room.git
   cd decision-room
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure Environment Variables:**
   Create a `.env` file in the root directory based on your AWS configuration. Example:
   ```env
   # Example .env configuration
   PORT=8080
   AWS_REGION=us-east-1
   # Amazon Nova Pro model ID
   NOVA_MODEL_ID=us.amazon.nova-pro-v1:0
   ```
   *Note: If running on AWS (e.g., App Runner), it is recommended to use IAM Instance Roles instead of access keys.*

4. **Add Avatar Videos:**
   Ensure that the `public/faces/` directory contains the appropriate video files for the characters:
   - `nautral_asian_woman.mp4`
   - `nautral_russian_man.mp4`
   - `nautral_black_man.mp4`
   - `nautral_white_woman.mp4`

## Running the Application

**Development Mode (with auto-reload):**
```bash
npm run dev
```

**Production Mode:**
```bash
npm start
```

Once the server is running, open your web browser and navigate to:
`http://localhost:8080` (or whichever port you specified in `.env`).

## How to Play

1. **Present**: Type or speak your case in the presentation box (minimum 10 characters). Click "Submit to Panel".
2. **Q&A**: Listen to and read questions from the different panel members. Type or speak your answers and engage with them. Click "End Q&A" whenever you feel you've answered enough.
3. **Deliberation**: Sit back and watch the panel deliberate on your presentation and answers.
4. **Metrics**: Review your final evaluation metrics to see how well you convinced the panel.

## License

MIT License
