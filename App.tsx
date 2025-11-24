
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { GoogleGenAI, Chat, Part, Content } from "@google/genai";
import Header from './components/Header';
import ChatView from './components/ChatView';
import ChatInput from './components/ChatInput';
import LiveVoiceView from './components/LiveVoiceView';
import Sidebar from './components/Sidebar';
import { Message, AspectRatio, ModelType, ChatSession } from './types';

const fileToGenerativePart = async (file: File): Promise<Part> => {
  const base64EncodedDataPromise = new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
    reader.readAsDataURL(file);
  });
  return {
    inlineData: { data: await base64EncodedDataPromise, mimeType: file.type },
  };
};

async function dataUrlToGenerativePart(dataUrl: string): Promise<Part> {
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    const reader = new FileReader();
    return new Promise((resolve, reject) => {
        reader.onloadend = () => {
            const base64Data = (reader.result as string).split(',')[1];
            resolve({ inlineData: { data: base64Data, mimeType: blob.type } });
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

const fileToDataURL = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
};


async function dataUrlToFile(dataUrl: string, filename: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename, { type: blob.type });
}

const AspectRatioControls: React.FC<{
  selected: AspectRatio;
  onChange: (ratio: AspectRatio) => void;
}> = ({ selected, onChange }) => {
  const aspectRatios: AspectRatio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
  return (
    <div className="flex flex-wrap justify-center gap-2 max-w-3xl mx-auto mb-3">
        {aspectRatios.map(ratio => (
            <button
                key={ratio}
                onClick={() => onChange(ratio)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    selected === ratio
                        ? 'bg-gray-600 text-white'
                        : 'bg-gray-800/60 text-gray-400 hover:bg-gray-700'
                }`}
            >
                {ratio}
            </button>
        ))}
    </div>
  );
};

const App: React.FC = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [model, setModel] = useState<ModelType>('gemini-2.5-flash');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('1:1');
  const [isVoiceMode, setIsVoiceMode] = useState(false);
  const [stagedImage, setStagedImage] = useState<{ url: string; file: File } | null>(null);
  const [lastGeneratedImage, setLastGeneratedImage] = useState<string | null>(null);
  
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [userLocation, setUserLocation] = useState<{latitude: number, longitude: number} | null>(null);

  const aiRef = useRef<GoogleGenAI | null>(null);
  const chatRef = useRef<Chat | null>(null);
  const fullTextRef = useRef('');

  // Geolocation setup
  useEffect(() => {
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                setUserLocation({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude
                });
            },
            (error) => {
                console.log("Geolocation permission denied or failed:", error);
            }
        );
    }
  }, []);

  useEffect(() => {
    try {
      const storedHistory = localStorage.getItem('chatHistory');
      if (storedHistory) {
        setChatHistory(JSON.parse(storedHistory));
      }
    } catch (error) {
        console.error("Failed to load chat history from localStorage", error);
    }
    
    try {
      if (!process.env.API_KEY) {
        console.warn("API_KEY environment variable not set.");
        return;
      }
      aiRef.current = new GoogleGenAI({ apiKey: process.env.API_KEY });
    } catch (error) {
       console.error("Failed to initialize GoogleGenAI:", error);
    }
  }, []);
  
  useEffect(() => {
    try {
      localStorage.setItem('chatHistory', JSON.stringify(chatHistory));
    } catch (error) {
      console.error("Failed to save chat history to localStorage", error);
    }
  }, [chatHistory]);
  
  const isChatModel = model === 'gemini-2.5-flash' || model === 'gemini-3-pro-preview';

  const initializeChat = useCallback((history: Content[] = []) => {
    if (!aiRef.current || !isChatModel) return;
    
    const systemInstruction = `You are CusstzzAI, a helpful and friendly AI assistant. Always identify yourself as CusstzzAI when asked about your identity. After providing your main response, you MUST include a separator '---SUGGESTIONS---' followed by three relevant, concise, and engaging follow-up questions for the user. Each suggestion should be on a new line.`;

    // Configuration for tools
    const config: any = { systemInstruction };

    // Add Search capability strictly for Pro model. 
    // Note: Google Maps is temporarily disabled as it is not supported by this model version yet.
    if (model === 'gemini-3-pro-preview') {
        config.tools = [{ googleSearch: {} }];
    }

    chatRef.current = aiRef.current.chats.create({
      model: model,
      config: config,
      history: history
    });
  }, [model, isChatModel]);


  useEffect(() => {
    initializeChat();
  }, [model, isChatModel, initializeChat]);
  
  // Realtime history saving effect
  useEffect(() => {
    // Don't save while a response is streaming
    if (isLoading) return; 

    const userMessages = messages.filter(m => m.sender === 'user');
    // Don't save an empty chat
    if (userMessages.length === 0) return;

    if (activeChatId) {
        // Update existing session
        setChatHistory(prev => {
            const currentSession = prev.find(s => s.id === activeChatId);
            // Prevent update loop if messages are identical
            if (currentSession && JSON.stringify(currentSession.messages) === JSON.stringify(messages)) {
                return prev;
            }
            return prev.map(session => 
                session.id === activeChatId 
                    ? { ...session, messages: messages, timestamp: Date.now() }
                    : session
            )
        });
    } else {
        // Create new session
        const title = userMessages[0].text.substring(0, 40) + (userMessages[0].text.length > 40 ? '...' : '');
        const newSession: ChatSession = {
            id: Date.now().toString(),
            title,
            messages,
            timestamp: Date.now(),
        };
        setChatHistory(prev => [...prev, newSession]);
        setActiveChatId(newSession.id);
    }
  }, [messages, isLoading, activeChatId]);


  const handleModelChange = useCallback((newModel: ModelType) => {
    if (model !== newModel) {
      setModel(newModel);
      setMessages([]);
      setIsLoading(false);
      if (stagedImage) {
        URL.revokeObjectURL(stagedImage.url);
      }
      setStagedImage(null);
      setLastGeneratedImage(null);
      setActiveChatId(null);
    }
  }, [model, stagedImage]);
  
  const handleFileChange = (file: File) => {
    setStagedImage({ url: URL.createObjectURL(file), file });
    setLastGeneratedImage(null); // Clear last generated image context
  };

  const handleClearStagedImage = () => {
    if (stagedImage) {
        URL.revokeObjectURL(stagedImage.url);
    }
    setStagedImage(null);
  };

  const handleStageImageForEditing = async (imageUrl: string) => {
      const fileName = `edit-${Date.now()}.png`;
      const file = await dataUrlToFile(imageUrl, fileName);
      setStagedImage({ url: URL.createObjectURL(file), file });
      setModel('gemini-2.5-flash-image');
      setLastGeneratedImage(null); // A manual edit starts a new context
  };

  const handleSendMessage = useCallback(async (text: string) => {
    if (isLoading || (!text.trim() && !stagedImage)) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      text,
      sender: 'user',
    };
    
    const imageFileToSend = stagedImage?.file;
    if (imageFileToSend) {
        const dataUrl = await fileToDataURL(imageFileToSend);
        userMessage.uploadedImageUrl = dataUrl;
    }
    
    setIsLoading(true);
    fullTextRef.current = '';
    
    const botMessageId = (Date.now() + 1).toString();
    const initialBotMessage: Message = {
        id: botMessageId,
        text: text, // This text might be replaced by streaming content or status updates
        sender: 'bot',
        isStreaming: true,
        model: model,
        statusText: 'Initializing...',
        ...((model === 'imagen-4.0-generate-001') && { aspectRatio: aspectRatio })
    };

    setMessages(prev => [...prev, userMessage, initialBotMessage]);
    
    const continuousEditImage = !stagedImage && lastGeneratedImage;
    if (stagedImage) {
      URL.revokeObjectURL(stagedImage.url);
    }
    setStagedImage(null);

    try {
        if (!aiRef.current) throw new Error("AI Client not initialized.");
        const aiClient = aiRef.current;
        
        if (model === 'gemini-2.5-flash-image' && (imageFileToSend || continuousEditImage)) {
            
            setMessages(prev => prev.map(msg => 
                msg.id === botMessageId ? { ...msg, statusText: 'Locking identity features & analyzing structure...' } : msg
            ));

            const imagePart = imageFileToSend 
              ? await fileToGenerativePart(imageFileToSend) 
              : await dataUrlToGenerativePart(continuousEditImage!);

            // --- STRICT IDENTITY LOCKING PROMPT ---
            // This instructs the model to prioritize preservation of the original image's identity
            const preservationPrompt = `
            STRICT INSTRUCTION FOR IMAGE EDITING:
            1. Task: ${text}
            2. CONSTRAINT: You MUST PRESERVE the identity, facial features, skin tone, and structure of the main subject EXACTLY. 
            3. CONSTRAINT: Do NOT regenerate the face. Keep the face looking exactly like the original image.
            4. CONSTRAINT: Keep the background, lighting, and style identical unless the task specifically asks to change them.
            5. Make the edit blend naturally. Return a photorealistic image.
            `;

            const textPart = { text: preservationPrompt };
            const response = await aiClient.models.generateContent({
                model: 'gemini-2.5-flash-image',
                contents: { parts: [imagePart, textPart] }
            });
            
            // Process response for image edit
            let imageUrl = '';
            let description = '';

            if (response.candidates && response.candidates[0].content.parts) {
                for (const part of response.candidates[0].content.parts) {
                    if (part.inlineData) {
                         const base64 = part.inlineData.data;
                         imageUrl = `data:${part.inlineData.mimeType};base64,${base64}`;
                    } else if (part.text) {
                        description += part.text;
                    }
                }
            }

            setMessages(prev => prev.map(msg => {
                if (msg.id === botMessageId) {
                    return {
                        ...msg,
                        isStreaming: false,
                        text: description || "Image edit complete.",
                        imageUrl: imageUrl || undefined
                    };
                }
                return msg;
            }));
            if (imageUrl) setLastGeneratedImage(imageUrl);

        } else if (model === 'imagen-4.0-generate-001') {
             // --- SILENT PROMPT OPTIMIZER ---
             
             setMessages(prev => prev.map(msg => 
                msg.id === botMessageId ? { ...msg, statusText: 'Optimizing prompt for Ultra Quality (8k)...' } : msg
             ));

             // Before sending to Imagen, we ask Flash to rewrite the prompt to be "professional grade".
             let enhancedPrompt = text;
             try {
                const optimizerResponse = await aiClient.models.generateContent({
                    model: 'gemini-2.5-flash',
                    contents: `You are an expert prompt engineer for AI image generation. 
                    Rewrite the following prompt to generate a high-fidelity, 8k resolution, photorealistic, and cinematically lit image.
                    Add details about texture, lighting, and composition to make it look professional (like the 'Pro' model).
                    Keep the original subject and intent.
                    Return ONLY the enhanced prompt text, no explanations.
                    
                    Original Prompt: "${text}"`
                });
                if (optimizerResponse.text) {
                    enhancedPrompt = optimizerResponse.text.trim();
                    console.log("Prompt enhanced silently:", enhancedPrompt);
                }
             } catch (optError) {
                 console.warn("Silent optimization failed, using original prompt", optError);
             }

             setMessages(prev => prev.map(msg => 
                msg.id === botMessageId ? { ...msg, statusText: 'Rendering high-fidelity image...' } : msg
             ));

             const response = await aiClient.models.generateImages({
                model: 'imagen-4.0-generate-001',
                prompt: enhancedPrompt,
                config: {
                    numberOfImages: 1,
                    aspectRatio: aspectRatio
                }
             });

             const base64 = response.generatedImages?.[0]?.image?.imageBytes;
             const imageUrl = base64 ? `data:image/png;base64,${base64}` : undefined;
             
             setMessages(prev => prev.map(msg => {
                if (msg.id === botMessageId) {
                    return {
                        ...msg,
                        isStreaming: false,
                        text: imageUrl ? `Generated image for: "${text}"` : "Failed to generate image.",
                        imageUrl: imageUrl
                    };
                }
                return msg;
            }));
             if (imageUrl) setLastGeneratedImage(imageUrl);

        } else if (isChatModel && chatRef.current) {
            // Standard Chat Streaming (Flash & Pro)
            setMessages(prev => prev.map(msg => 
                msg.id === botMessageId ? { ...msg, statusText: 'Thinking...' } : msg
             ));

            const result = await chatRef.current.sendMessageStream({ message: text });
            
            let fullResponseText = '';
            let groundingMetadata = null;

            for await (const chunk of result) {
                const chunkText = chunk.text || '';
                fullResponseText += chunkText;
                fullTextRef.current = fullResponseText;
                
                // Capture grounding metadata if available (for Search)
                if (chunk.candidates?.[0]?.groundingMetadata) {
                    groundingMetadata = chunk.candidates[0].groundingMetadata;
                }

                setMessages(prev => prev.map(msg => {
                    if (msg.id === botMessageId) {
                        return {
                            ...msg,
                            text: fullResponseText,
                            groundingMetadata: groundingMetadata // Update metadata as it comes in
                        };
                    }
                    return msg;
                }));
            }

            // Post-processing for suggestions
            const parts = fullResponseText.split('---SUGGESTIONS---');
            const mainText = parts[0].trim();
            const suggestionText = parts[1] ? parts[1].trim() : '';
            const suggestions = suggestionText.split('\n').filter(s => s.trim().length > 0);

            setMessages(prev => prev.map(msg => {
                if (msg.id === botMessageId) {
                    return {
                        ...msg,
                        isStreaming: false,
                        text: mainText,
                        suggestions: suggestions.length > 0 ? suggestions : undefined
                    };
                }
                return msg;
            }));
        }
    } catch (error) {
      console.error("Generation error:", error);
      setMessages(prev => prev.map(msg => {
        if (msg.id === botMessageId) {
            return {
                ...msg,
                isStreaming: false,
                text: "Maaf, terjadi kesalahan saat memproses permintaan Anda. Silakan coba lagi."
            };
        }
        return msg;
      }));
    } finally {
      setIsLoading(false);
    }
  }, [isLoading, model, stagedImage, aspectRatio, isChatModel, lastGeneratedImage]);

  const handleLoadChat = (sessionId: string) => {
    const session = chatHistory.find(s => s.id === sessionId);
    if (session) {
        setMessages(session.messages);
        setActiveChatId(session.id);
        
        // Re-initialize chat context with history
        if (aiRef.current && isChatModel) {
            const history: Content[] = session.messages.map(m => ({
                role: m.sender === 'user' ? 'user' : 'model',
                parts: [{ text: m.text }]
            }));
            // Remove last message to avoid duplication in history initialization if needed, 
            // but here we just reload the whole view.
            // Actually, we need to re-create the chat object with this history.
            initializeChat(history);
        }
    }
  };

  const handleNewChat = () => {
    setMessages([]);
    setActiveChatId(null);
    setStagedImage(null);
    setLastGeneratedImage(null);
    initializeChat();
  };

  return (
    <div className="flex flex-col h-screen bg-[#0D0D0D] text-white relative overflow-hidden">
      <Sidebar 
        isOpen={isSidebarOpen} 
        onClose={() => setIsSidebarOpen(false)} 
        history={chatHistory}
        onLoadChat={handleLoadChat}
        onNewChat={handleNewChat}
        activeChatId={activeChatId}
      />
      
      <Header 
        model={model} 
        onModelChange={handleModelChange} 
        onToggleSidebar={() => setIsSidebarOpen(true)}
        onNewChat={handleNewChat}
      />

      <main className="flex-grow overflow-y-auto pt-20 pb-32 scrollbar-hide">
        <ChatView 
            messages={messages} 
            isLoading={isLoading} 
            onSendMessage={handleSendMessage} 
            onStageImageForEditing={handleStageImageForEditing}
        />
      </main>

      <div className="fixed bottom-0 left-0 right-0 bg-gradient-to-t from-[#0D0D0D] via-[#0D0D0D] to-transparent pt-10 pb-6 px-4 z-10">
        {(model === 'imagen-4.0-generate-001') && (
            <AspectRatioControls selected={aspectRatio} onChange={setAspectRatio} />
        )}
        <ChatInput 
            onSendMessage={handleSendMessage} 
            isLoading={isLoading} 
            onVoiceClick={() => setIsVoiceMode(true)}
            onFileChange={handleFileChange}
            stagedImage={stagedImage}
            clearStagedImage={handleClearStagedImage}
            model={model}
        />
      </div>

      {isVoiceMode && (
        <LiveVoiceView 
            onClose={() => setIsVoiceMode(false)} 
            onSend={(text) => {
                setIsVoiceMode(false);
                if(text) handleSendMessage(text);
            }}
        />
      )}
    </div>
  );
};

export default App;
