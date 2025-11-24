import React, { useState, useRef, useEffect } from 'react';
import { PlusIcon, SendIcon, VoiceIcon, CloseIcon, SparklesIcon, SpinnerIcon } from './Icons';
import { ModelType } from '../types';
import { GoogleGenAI } from "@google/genai";

interface ChatInputProps {
  onSendMessage: (message: string) => void;
  isLoading: boolean;
  onVoiceClick: () => void;
  onFileChange: (file: File) => void;
  stagedImage: { url: string; file: File } | null;
  clearStagedImage: () => void;
  model: ModelType;
}

const ChatInput: React.FC<ChatInputProps> = ({ 
    onSendMessage, 
    isLoading, 
    onVoiceClick,
    onFileChange,
    stagedImage,
    clearStagedImage,
    model
}) => {
  const [inputValue, setInputValue] = useState('');
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [isEnhanced, setIsEnhanced] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      const scrollHeight = textarea.scrollHeight;
      textarea.style.height = `${scrollHeight}px`;
    }
  }, [inputValue]);

  // Reset enhanced state when user types manually
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputValue(e.target.value);
    if (isEnhanced) setIsEnhanced(false);
  };

  const handleSend = () => {
    if ((inputValue.trim() || stagedImage) && !isLoading) {
      onSendMessage(inputValue);
      setInputValue('');
      setIsEnhanced(false);
    }
  };

  const handleEnhancePrompt = async () => {
    if (!inputValue.trim() || isEnhancing) return;

    setIsEnhancing(true);
    try {
        if (!process.env.API_KEY) throw new Error("API Key not found");
        
        const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: `Rewrite the following user prompt to be comprehensive, detailed, and optimized for an AI Large Language Model to get the best possible result. Keep the original intent but expand on it. Do not add any preamble or conversational text, just output the enhanced prompt directly.
            
            User Prompt: "${inputValue}"`,
        });

        if (response.text) {
            setInputValue(response.text.trim());
            setIsEnhanced(true);
        }
    } catch (error) {
        console.error("Failed to enhance prompt:", error);
    } finally {
        setIsEnhancing(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };
  
  const handlePlusClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onFileChange(file);
    }
    // Reset file input value to allow selecting the same file again
    if(fileInputRef.current) {
        fileInputRef.current.value = '';
    }
  };

  const placeholderText = stagedImage 
    ? "Describe the image or ask a question..." 
    : "Message CusstzzAI...";

  const isFileUploadDisabled = model === 'imagen-4.0-generate-001';

  return (
    <div className="relative max-w-3xl mx-auto">
      {/* Glow effect */}
      <div className="absolute -inset-1 bg-gradient-to-r from-[#00c6ff] via-[#8a2be2] to-[#00eaff] rounded-[22px] blur-xl opacity-60 animate-gradient transition-opacity duration-300"></div>
      
      {/* Main input container */}
      <div className="relative flex flex-col p-3 bg-[#1A1A1A] rounded-[20px] border border-gray-700/50">
        {stagedImage && (
            <div className="relative self-start mb-2 p-1 border border-gray-600 rounded-md">
                <img src={stagedImage.url} alt="Preview" className="h-20 w-20 object-cover rounded" />
                <button 
                  onClick={clearStagedImage} 
                  className="absolute -top-2 -right-2 bg-gray-800 border border-gray-600 rounded-full p-1 text-white hover:bg-gray-700"
                  aria-label="Remove image"
                >
                    <CloseIcon className="w-4 h-4" />
                </button>
            </div>
        )}
        <textarea
          ref={textareaRef}
          rows={1}
          value={inputValue}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholderText}
          className="w-full px-2 py-2 bg-transparent text-gray-200 placeholder-gray-500 focus:outline-none resize-none max-h-40 overflow-y-auto"
          disabled={isLoading}
        />
        <div className="flex items-center justify-between mt-2">
          <div className="flex items-center gap-1">
              <button 
                onClick={handleEnhancePrompt}
                disabled={isEnhancing || !inputValue.trim()}
                className={`p-2 transition-colors rounded-full hover:bg-gray-700/50 disabled:opacity-50 disabled:cursor-not-allowed ${isEnhanced ? 'text-yellow-400' : 'text-gray-400 hover:text-white'}`}
                title="Enhance Prompt with AI"
              >
                  {isEnhancing ? (
                    <SpinnerIcon className="w-5 h-5 animate-spin text-blue-400" />
                  ) : (
                    <SparklesIcon className={`w-5 h-5 ${isEnhanced ? 'fill-yellow-400/20' : ''}`} />
                  )}
              </button>
               <button 
                 onClick={handlePlusClick} 
                 disabled={isFileUploadDisabled}
                 className="p-2 text-gray-400 hover:text-white transition-colors rounded-full hover:bg-gray-700/50 disabled:opacity-50 disabled:cursor-not-allowed"
                 title={isFileUploadDisabled ? "File upload not available for Imagen model" : "Upload file"}
                >
                  <PlusIcon className="w-5 h-5" />
              </button>
              <input 
                type="file" 
                ref={fileInputRef} 
                className="hidden" 
                accept="image/png, image/jpeg, image/webp"
                onChange={handleFileSelect}
              />
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onVoiceClick} className="p-2 text-gray-400 hover:text-white transition-colors rounded-full hover:bg-gray-700/50">
                <VoiceIcon className="w-5 h-5" />
            </button>
            <button
                onClick={handleSend}
                disabled={isLoading || (!inputValue.trim() && !stagedImage)}
                className="p-2.5 text-white bg-blue-600 rounded-full disabled:bg-gray-600 disabled:cursor-not-allowed hover:bg-blue-500 transition-colors"
            >
                <SendIcon className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
      <p className="text-center text-xs text-gray-600 pt-2">
        © 2025 Cusstzz | Indonesian Inc.
      </p>
    </div>
  );
};

export default ChatInput;