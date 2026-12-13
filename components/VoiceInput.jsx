'use client';

import {useEffect, useRef, useState} from 'react';

const recordingTypes = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const browserRecognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const closeMicrophone = stream => stream?.getTracks().forEach(track => track.stop());

function microphoneError(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return 'Microphone access was blocked. Allow it in your browser and try again.';
  }
  if (error.name === 'NotFoundError') return 'No microphone was found. Connect one and try again.';
  if (error.name === 'NotReadableError') return 'The microphone is busy. Close the other app and retry.';
  return 'The microphone could not start. Check your device and try again.';
}

export default function VoiceInput({cloud, onTranscript, disabled}) {
  const [language, setLanguage] = useState('en');
  const [phase, setPhase] = useState('idle');
  const [message, setMessage] = useState('');
  const [clip, setClip] = useState('');
  const [dictation, setDictation] = useState(false);
  const operation = useRef(null);
  const clipUrl = useRef('');

  useEffect(() => {
    setDictation(Boolean(browserRecognition()));
    return () => {
      const current = operation.current;
      operation.current = null;
      if (current) {
        clearTimeout(current.timer);
        current.request?.abort();
        current.recognition?.abort();
        closeMicrophone(current.stream);
      }
      if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
    };
  }, []);

  function finish(current, status) {
    if (operation.current !== current) return;
    clearTimeout(current.timer);
    operation.current = null;
    setPhase('idle');
    setMessage(status);
  }

  function transcript(current, text) {
    if (operation.current !== current) return;
    onTranscript(text);
    finish(current, 'Transcript added to the question. Edit it, then press Send.');
  }

  async function processRecording(current, audio) {
    clearTimeout(current.timer);
    closeMicrophone(current.stream);
    if (operation.current !== current) return;
    if (!audio.size) return finish(current, 'No audio was captured. Try recording again.');
    if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
    clipUrl.current = URL.createObjectURL(audio);
    setClip(clipUrl.current);
    if (!cloud) return finish(current, 'Recording ready to play. Use Dictate to enter text if your browser supports it.');
    setPhase('transcribing');
    setMessage('Transcribing the recording…');
    const payload = new FormData();
    payload.set('audio', audio, 'recording');
    payload.set('language', language);
    current.request = new AbortController();
    try {
      const response = await fetch('/api/transcribe', {
        method: 'POST', body: payload, signal: current.request.signal
      });
      const result = await response.json();
      if (!response.ok || !result.text) throw new Error(result.error || 'No transcript returned.');
      transcript(current, result.text);
    } catch (error) {
      finish(current, error.message || 'Transcription failed. The recording is available to play.');
    }
  }

  async function startRecording() {
    if (operation.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMessage('Recording needs a supported browser on localhost or HTTPS.');
      return;
    }
    const current = {};
    operation.current = current;
    setPhase('opening');
    setMessage('Allow microphone access to start recording.');
    try {
      current.stream = await navigator.mediaDevices.getUserMedia({audio: true});
      if (operation.current !== current) {
        closeMicrophone(current.stream);
        return;
      }
      const mimeType = recordingTypes.find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(current.stream, mimeType ? {mimeType} : undefined);
      current.recorder = recorder;
      const chunks = [];
      recorder.ondataavailable = ({data}) => { if (data.size) chunks.push(data); };
      recorder.onstop = () => {
        const type = recorder.mimeType || chunks[0]?.type || 'audio/webm';
        void processRecording(current, new Blob(chunks, {type}));
      };
      recorder.onerror = () => {
        closeMicrophone(current.stream);
        finish(current, 'Recording stopped unexpectedly. Try again.');
      };
      recorder.start();
      current.timer = setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, 45_000);
      setPhase('recording');
      setMessage('Recording… press Stop when finished. Maximum 45 seconds.');
    } catch (error) {
      closeMicrophone(current.stream);
      finish(current, microphoneError(error));
    }
  }

  function startDictation() {
    if (operation.current) return;
    const Recognition = browserRecognition();
    if (!Recognition) return;
    const recognition = new Recognition();
    const current = {recognition};
    operation.current = current;
    recognition.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = event => {
      const text = Array.from(event.results)
        .filter(result => result.isFinal).map(result => result[0].transcript.trim()).join(' ');
      if (text) transcript(current, text);
    };
    recognition.onend = () => finish(current, 'No speech was detected. Try dictating again.');
    recognition.onerror = ({error}) => {
      const description = error === 'not-allowed' || error === 'service-not-allowed'
        ? 'Browser dictation was blocked. Check microphone permissions.'
        : 'Browser dictation is unavailable. You can still record a clip or type your question.';
      finish(current, description);
    };
    setPhase('dictating');
    setMessage('Listening for your question…');
    try {
      recognition.start();
      current.timer = setTimeout(() => {
        if (operation.current === current) recognition.stop();
      }, 45_000);
    } catch (error) {
      finish(current, microphoneError(error));
    }
  }

  const active = phase !== 'idle';
  const stop = () => {
    const current = operation.current;
    if (current) clearTimeout(current.timer);
    if (current?.recorder?.state === 'recording') {
      current.recorder.stop();
      setPhase('finishing');
    } else if (current?.recognition && phase === 'dictating') {
      current.recognition.stop();
      setPhase('finishing');
    }
  };

  return <section className="voice-panel" aria-label="Voice input">
    <div className="voice-toolbar">
      <label className="voice-language">Voice language
        <select value={language} disabled={active} onChange={event => setLanguage(event.target.value)}>
          <option value="en">English (India)</option>
          <option value="hi">Hindi</option>
        </select>
      </label>
      {phase === 'recording' || phase === 'dictating'
        ? <button type="button" className="voice-stop" onClick={stop}>Stop</button>
        : <button type="button" className="subtle" onClick={startRecording} disabled={active || disabled}>
          {cloud ? 'Record & transcribe' : 'Record voice'}
        </button>}
      {dictation && <button type="button" className="subtle" onClick={startDictation} disabled={active || disabled}>Dictate</button>}
    </div>
    {message && <p className="voice-status" role="status">{message}</p>}
    {clip && <audio className="voice-clip" aria-label="Recorded voice clip" controls src={clip} preload="metadata" />}
  </section>;
}
