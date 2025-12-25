
import React, { useState, useEffect, useRef } from 'react';
import { TargetLanguage, Subtitle, TranslationState } from './types';
import { processVideoTranslation } from './services/geminiService';
import { PlayIcon, GlobeIcon, LoadingSpinner, YoutubeIcon, SparklesIcon } from './components/Icons';

declare global {
  interface Window {
    onYouTubeIframeAPIReady: () => void;
    YT: any;
  }
}

const App: React.FC = () => {
  const [url, setUrl] = useState('');
  const [videoId, setVideoId] = useState('');
  const [targetLang, setTargetLang] = useState<TargetLanguage>(TargetLanguage.TAMIL);
  const [status, setStatus] = useState<TranslationState>({
    isProcessing: false,
    progress: 0,
    step: 'idle'
  });
  const [videoTitle, setVideoTitle] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [translatedSubs, setTranslatedSubs] = useState<(Subtitle & { audioBuffer?: AudioBuffer })[]>([]);

  const playerRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const scheduledAudioNodes = useRef<Set<AudioBufferSourceNode>>(new Set());
  const playerContainerRef = useRef<HTMLDivElement>(null);

  // Initialize YouTube Player
  useEffect(() => {
    if (!videoId) return;

    const initPlayer = () => {
      if (playerRef.current) {
        playerRef.current.destroy();
      }

      playerRef.current = new window.YT.Player('youtube-player', {
        videoId: videoId,
        playerVars: {
          autoplay: 1,
          mute: 1,
          controls: 0, // We use custom controls
          modestbranding: 1,
          rel: 0,
          origin: window.location.origin,
          enablejsapi: 1
        },
        events: {
          onStateChange: (event: any) => {
            if (event.data === window.YT.PlayerState.PLAYING) {
              setIsPlaying(true);
              syncAudioWithVideo();
            } else if (event.data === window.YT.PlayerState.PAUSED) {
              setIsPlaying(false);
              stopAllAudio();
            } else if (event.data === window.YT.PlayerState.ENDED) {
              setIsPlaying(false);
              stopAllAudio();
            }
          }
        }
      });
    };

    if (window.YT && window.YT.Player) {
      initPlayer();
    } else {
      window.onYouTubeIframeAPIReady = initPlayer;
    }

    return () => {
      if (playerRef.current) playerRef.current.destroy();
    };
  }, [videoId]);

  // Video ID Extraction
  useEffect(() => {
    const extractId = (link: string) => {
      const regex = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/;
      const match = link.match(regex);
      return match ? match[1] : null;
    };
    const id = extractId(url.trim());
    if (id) setVideoId(id);
  }, [url]);

  const stopAllAudio = () => {
    scheduledAudioNodes.current.forEach(node => {
      try { node.stop(); } catch (e) {}
    });
    scheduledAudioNodes.current.clear();
  };

  const syncAudioWithVideo = () => {
    if (!audioContextRef.current || !playerRef.current || status.step !== 'completed') return;
    
    stopAllAudio();
    const currentTime = playerRef.current.getCurrentTime();
    const now = audioContextRef.current.currentTime;

    translatedSubs.forEach(sub => {
      // Only schedule audio segments that haven't finished yet
      if (sub.audioBuffer && sub.endTime > currentTime) {
        const offsetInAudio = Math.max(0, currentTime - sub.startTime);
        const delayUntilStart = Math.max(0, sub.startTime - currentTime);

        const source = audioContextRef.current!.createBufferSource();
        source.buffer = sub.audioBuffer;
        source.connect(audioContextRef.current!.destination);
        
        // Start playing the buffer from the calculated offset
        source.start(now + delayUntilStart, offsetInAudio);
        scheduledAudioNodes.current.add(source);
        source.onended = () => scheduledAudioNodes.current.delete(source);
      }
    });
  };

  const handleTranslate = async () => {
    if (!videoId) {
      setStatus(prev => ({ ...prev, error: "Invalid URL" }));
      return;
    }

    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    
    stopAllAudio();
    setStatus({ isProcessing: true, progress: 10, step: 'analyzing' });

    try {
      const result = await processVideoTranslation(url, targetLang, (msg) => {
        setStatus(prev => ({ ...prev, step: 'transcribing' }));
      });
      
      setVideoTitle(result.title);
      setTranslatedSubs(result.subtitles);
      setStatus({ isProcessing: false, progress: 100, step: 'completed' });
      
      // Auto-start sync if video is already playing
      if (isPlaying) syncAudioWithVideo();
    } catch (err: any) {
      setStatus({ isProcessing: false, progress: 0, step: 'error', error: "AI sync failed." });
    }
  };

  // Control Handlers
  const togglePlay = () => {
    if (!playerRef.current) return;
    if (isPlaying) {
      playerRef.current.pauseVideo();
    } else {
      playerRef.current.playVideo();
    }
  };

  const seek = (seconds: number) => {
    if (!playerRef.current) return;
    const currentTime = playerRef.current.getCurrentTime();
    playerRef.current.seekTo(currentTime + seconds, true);
    // Audio sync is handled by the onStateChange event trigger
  };

  return (
    <div className="min-h-screen flex flex-col items-center py-12 px-4 md:px-8 bg-[#020617] text-slate-200">
      {/* Header */}
      <div className="max-w-4xl w-full text-center mb-8 animate-in fade-in duration-1000">
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-black uppercase tracking-[0.2em] mb-4">
          <SparklesIcon className="w-3.5 h-3.5" />
          VoxSync Neural Engine
        </div>
        <h1 className="text-5xl md:text-7xl font-black mb-2 tracking-tighter">
          <span className="gradient-text">VOXSYNC</span>
        </h1>
        <p className="text-slate-500 font-medium tracking-wide">
          Experience world content in <span className="text-blue-400 font-bold">{targetLang}</span>
        </p>
      </div>

      <div className="max-w-5xl w-full space-y-6">
        
        {/* Media Bar */}
        {videoId && (
          <div className="glass-card p-4 rounded-3xl border border-white/5 flex items-center justify-between gap-4 animate-in slide-in-from-top-4 duration-500">
            <div className="flex items-center gap-4 min-w-0">
              <div className="bg-red-500/10 p-2.5 rounded-2xl shrink-0 border border-red-500/10">
                <YoutubeIcon className="w-5 h-5 text-red-500" />
              </div>
              <div className="min-w-0">
                <h3 className="text-slate-100 font-bold truncate text-sm">
                  {videoTitle || "Untitled Stream"}
                </h3>
                <p className="text-[10px] text-slate-500 font-mono truncate opacity-60">{url}</p>
              </div>
            </div>
            <a href={url} target="_blank" className="bg-white/5 hover:bg-white/10 px-4 py-2 rounded-xl text-[10px] text-white font-black uppercase tracking-widest transition-all">
              Link
            </a>
          </div>
        )}

        {/* Player + Controls Container */}
        <div className="relative group">
          <div className="relative aspect-video rounded-[2.5rem] overflow-hidden bg-black shadow-[0_0_100px_rgba(0,0,0,0.5)] border border-white/5 ring-1 ring-white/5">
            <div id="youtube-player" className="w-full h-full absolute inset-0"></div>
            
            {!videoId && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-600 bg-slate-900/40 backdrop-blur-md">
                <YoutubeIcon className="w-16 h-16 mb-4 opacity-20" />
                <p className="text-xs font-black uppercase tracking-widest">Awaiting Source</p>
              </div>
            )}

            {/* AI Status Badge */}
            {status.step === 'completed' && (
              <div className="absolute top-6 left-6 flex items-center gap-2 bg-blue-600/90 backdrop-blur-md px-4 py-2 rounded-full border border-white/20 shadow-xl pointer-events-none z-10">
                <div className="w-1.5 h-1.5 rounded-full bg-white animate-ping"></div>
                <span className="text-[9px] font-black text-white uppercase tracking-widest">AI Voice Synced</span>
              </div>
            )}
          </div>

          {/* Custom Controls Bar */}
          {videoId && (
            <div className="mt-6 glass-card p-6 rounded-[2rem] border border-white/5 flex items-center justify-center gap-10 shadow-2xl">
              <button 
                onClick={() => seek(-10)} 
                className="p-3 rounded-full hover:bg-white/5 text-slate-400 hover:text-white transition-all active:scale-90"
                title="Backward 10s"
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12.066 11.2a1 1 0 000 1.6l5.334 4A1 1 0 0019 16V8a1 1 0 00-1.6-.8l-5.334 4zM4.066 11.2a1 1 0 000 1.6l5.334 4A1 1 0 0011 16V8a1 1 0 00-1.6-.8l-5.334 4z" />
                </svg>
              </button>

              <button 
                onClick={togglePlay} 
                className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center hover:scale-110 active:scale-95 transition-all shadow-xl"
                title={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? (
                  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                  </svg>
                ) : (
                  <svg className="w-8 h-8 translate-x-0.5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </button>

              <button 
                onClick={() => seek(10)} 
                className="p-3 rounded-full hover:bg-white/5 text-slate-400 hover:text-white transition-all active:scale-90"
                title="Forward 10s"
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.934 12.8a1 1 0 000-1.6l-5.334-4A1 1 0 005 8v8a1 1 0 001.6.8l5.334-4zM19.934 12.8a1 1 0 000-1.6l-5.334-4A1 1 0 0013 8v8a1 1 0 001.6.8l5.334-4z" />
                </svg>
              </button>
            </div>
          )}
        </div>

        {/* Input Controls */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-7">
            <input 
              type="text"
              placeholder="Paste YouTube Link..."
              className="w-full px-6 py-4 rounded-2xl bg-slate-900/50 border border-white/5 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all text-sm"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="md:col-span-3">
            <select 
              className="w-full px-6 py-4 rounded-2xl bg-slate-900/50 border border-white/5 text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 appearance-none cursor-pointer font-bold text-sm"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value as TargetLanguage)}
            >
              {Object.values(TargetLanguage).map((lang) => (
                <option key={lang} value={lang} className="bg-slate-900">{lang}</option>
              ))}
            </select>
          </div>
          <button 
            onClick={handleTranslate}
            disabled={status.isProcessing || !videoId}
            className={`md:col-span-2 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest text-white flex items-center justify-center gap-2 transition-all ${
              status.isProcessing || !videoId 
                ? 'bg-slate-800 text-slate-600 cursor-not-allowed border border-white/5' 
                : 'bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-600/20 active:scale-95'
            }`}
          >
            {status.isProcessing ? (
              <LoadingSpinner className="w-4 h-4" />
            ) : (
              <span>Translate</span>
            )}
          </button>
        </div>

        {/* Status */}
        {status.isProcessing && (
          <div className="flex items-center justify-center gap-3 text-[10px] font-black uppercase tracking-[0.3em] text-blue-500 py-4 animate-pulse">
            {status.step === 'analyzing' ? 'Decoding Content' : 'Synthesizing Audio'}
          </div>
        )}

        {status.error && (
          <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-500 text-[10px] font-bold text-center uppercase tracking-widest">
            {status.error}
          </div>
        )}
      </div>

      <style>{`
        .gradient-text {
          background: linear-gradient(to right, #60a5fa, #a78bfa);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
        }
        @keyframes fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .animate-in { animation: fade-in 0.8s ease-out forwards; }
      `}</style>
    </div>
  );
};

export default App;
