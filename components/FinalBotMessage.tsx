
import React, { useState, useEffect, useRef } from 'react';
import { Message, AspectRatio } from '../types';
import { GoogleGenAI, Modality } from "@google/genai";
import { HeartIcon, CopyIcon, CheckIcon, ShareIcon, PlayIcon, StopIcon, SpinnerIcon, SparklesIcon, DownloadIcon, EditIcon, CusstzzLogo, GlobeIcon } from './Icons';

interface FinalBotMessageProps {
  message: Message;
  onStageImageForEditing: (imageUrl: string) => void;
}

// Helper functions for audio decoding
function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

const ShimmerPlaceholder: React.FC = () => (
    <div className="space-y-3 mt-2">
        <div className="h-4 bg-gray-700 rounded w-3/4 shimmer-bg"></div>
        <div className="h-4 bg-gray-700 rounded w-full shimmer-bg"></div>
        <div className="h-4 bg-gray-700 rounded w-5/6 shimmer-bg"></div>
    </div>
);

const ImageLoadingPlaceholder: React.FC<{ aspectRatio: AspectRatio; statusText?: string }> = ({ aspectRatio, statusText }) => {
    const getAspectRatioClass = () => {
        switch (aspectRatio) {
            case '1:1': return 'aspect-square';
            case '16:9': return 'aspect-video';
            case '9:16': return 'aspect-[9/16]';
            case '4:3': return 'aspect-[4/3]';
            case '3:4': return 'aspect-[3/4]';
            default: return 'aspect-square';
        }
    };

    return (
        <div className={`relative mt-2 w-full max-w-md ${getAspectRatioClass()} bg-gray-900/50 border border-gray-700/50 rounded-lg flex flex-col items-center justify-center overflow-hidden transition-all duration-300`}>
            <div className="absolute inset-0 bg-gradient-to-br from-gray-800/50 via-gray-900/50 to-blue-900/30 animate-gradient"></div>
            <div className="relative z-10 flex flex-col items-center justify-center text-center text-gray-400 px-4">
                <SparklesIcon className="w-10 h-10 mb-3 text-blue-400 opacity-80 animate-[pulse-icon_3s_ease-in-out_infinite]" />
                <p className="font-medium text-gray-300 animate-pulse">{statusText || 'Generating image...'}</p>
                <p className="text-xs text-gray-500 mt-1">Using Gemini Pro Engine</p>
            </div>
        </div>
    );
};


const ActionButton: React.FC<{ onClick: () => void; children: React.ReactNode; disabled?: boolean }> = ({ onClick, children, disabled }) => (
    <button
        onClick={onClick}
        disabled={disabled}
        className="p-2 text-gray-400 hover:text-white hover:bg-gray-700/50 rounded-full transition-all duration-200 transform hover:scale-110 disabled:cursor-not-allowed disabled:opacity-50"
    >
        {children}
    </button>
);

const FinalBotMessage: React.FC<FinalBotMessageProps> = ({ message, onStageImageForEditing }) => {
  const [isLiked, setIsLiked] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isTtsLoading, setIsTtsLoading] = useState(false);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    // Cleanup audio context and source on component unmount
    return () => {
      audioSourceRef.current?.stop();
      audioContextRef.current?.close().catch(console.error);
    };
  }, []);

  const handleCopy = () => {
    navigator.clipboard.writeText(message.text);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };
  
  const handleDownload = () => {
    if (!message.imageUrl) return;
    const link = document.createElement('a');
    link.href = message.imageUrl;
    link.download = `CusstzzAI-${Date.now()}.jpeg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  
  const handleEdit = () => {
    if (message.imageUrl) {
        onStageImageForEditing(message.imageUrl);
    }
  };

  const handlePlayPause = async () => {
    if (isPlaying) {
      audioSourceRef.current?.stop();
      setIsPlaying(false);
      return;
    }

    if (isTtsLoading) return;
    
    setIsTtsLoading(true);
    try {
      if (!process.env.API_KEY) {
        throw new Error("API Key not found.");
      }
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [{ parts: [{ text: message.text }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' }, // Natural, human-like voice
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio) {
        if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
          audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
        }
        const ctx = audioContextRef.current;
        const audioBuffer = await decodeAudioData(decode(base64Audio), ctx, 24000, 1);
        
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);
        source.onended = () => {
          setIsPlaying(false);
          audioSourceRef.current = null;
        };
        source.start();
        audioSourceRef.current = source;
        setIsPlaying(true);
      }
    } catch (error) {
      console.error("Error generating or playing speech:", error);
    } finally {
      setIsTtsLoading(false);
    }
  };

  const finalAnswerHtml = (message.text && !message.imageUrl) 
    ? (typeof window.marked?.parse === 'function' ? window.marked.parse(message.text) : `<p>${message.text.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`)
    : '';

  // Extract grounding (sources)
  const sources = message.groundingMetadata?.groundingChunks?.map((chunk: any, index: number) => {
      if (chunk.web) {
          return {
              type: 'web',
              title: chunk.web.title || 'Web Source',
              uri: chunk.web.uri,
              id: index
          };
      }
      if (chunk.maps) {
           return {
              type: 'maps',
              title: chunk.maps.title || 'Maps Location',
              uri: chunk.maps.uri, // Specific map URI not always directly provided in simple chunks, but sometimes present.
              id: index
          };
      }
      return null;
  }).filter(Boolean) || [];

  return (
    <div className="flex gap-4 items-start my-6">
      <CusstzzLogo className="w-8 h-8 rounded-full flex-shrink-0 mt-2" />
      <div className="w-full max-w-xl">
        <p className="font-medium text-gray-200">CusstzzAI</p>
        
        {message.isStreaming && message.aspectRatio ? (
            <div>
              <ImageLoadingPlaceholder aspectRatio={message.aspectRatio} statusText={message.statusText} />
              {/* Only show text if specifically intended, otherwise it looks duplicated with placeholder */}
              {/* <p className="text-sm text-gray-400 mt-2 italic">{message.text}</p> */}
            </div>
        ) : message.imageUrl ? (
          <div className="mt-2">
            <img src={message.imageUrl} alt={message.text} className="rounded-lg border border-gray-700/50" />
            <p className="text-sm text-gray-400 mt-2 italic">{message.text}</p>
          </div>
        ) : message.isStreaming ? (
            <ShimmerPlaceholder />
        ) : (
          <div
            className="prose"
            dangerouslySetInnerHTML={{ __html: finalAnswerHtml }}
          />
        )}
        
        {/* Sources / Grounding Display */}
        {!message.isStreaming && sources.length > 0 && (
            <div className="mt-4 pt-3 border-t border-gray-800">
                <p className="text-xs font-semibold text-gray-400 mb-2 flex items-center gap-1">
                    <GlobeIcon className="w-3 h-3" /> SOURCES
                </p>
                <div className="flex flex-wrap gap-2">
                    {sources.map((source: any) => (
                        <a 
                            key={source.id} 
                            href={source.uri} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-xs bg-gray-800 hover:bg-gray-700 text-blue-400 px-2 py-1 rounded border border-gray-700 transition-colors max-w-full truncate"
                        >
                            {source.title}
                        </a>
                    ))}
                </div>
            </div>
        )}

        {!message.isStreaming && (message.text || message.imageUrl) && (
            <div className="flex items-center gap-2 mt-3">
                <ActionButton onClick={() => setIsLiked(!isLiked)}>
                    <HeartIcon className={`w-5 h-5 transition-colors ${isLiked ? 'liked-heart' : ''}`} />
                </ActionButton>
                <ActionButton onClick={handleCopy}>
                    {isCopied ? <CheckIcon className="w-5 h-5 text-green-500" /> : <CopyIcon className="w-5 h-5" />}
                </ActionButton>
                <ActionButton onClick={handleCopy}>
                    <ShareIcon className="w-5 h-5" />
                </ActionButton>
                {message.imageUrl && (
                  <>
                    <ActionButton onClick={handleDownload}>
                        <DownloadIcon className="w-5 h-5" />
                    </ActionButton>
                    <ActionButton onClick={handleEdit}>
                        <EditIcon className="w-5 h-5" />
                    </ActionButton>
                  </>
                )}
                {!message.imageUrl && (
                  <ActionButton onClick={handlePlayPause} disabled={isTtsLoading}>
                      {isTtsLoading ? (
                          <SpinnerIcon className="w-5 h-5 animate-spin" />
                      ) : isPlaying ? (
                          <StopIcon className="w-5 h-5" />
                      ) : (
                          <PlayIcon className="w-5 h-5" />
                      )}
                  </ActionButton>
                )}
            </div>
        )}
      </div>
    </div>
  );
};

export default FinalBotMessage;
