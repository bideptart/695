import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';

// Which Captain assistant the admin is working on, shared by every Captain page
// (Settings, Guardrails, Response guidelines, FAQs, Documents, Playground, the
// conversation AI panel, ...). Kept in memory for the browser session only —
// deliberately not persisted to localStorage.
type CaptainAssistantContextValue = {
  selectedAssistantId: string;
  setSelectedAssistantId: Dispatch<SetStateAction<string>>;
};

const CaptainAssistantContext = createContext<CaptainAssistantContextValue | null>(null);

export const CaptainAssistantProvider = ({ children }: { children: ReactNode }) => {
  const [selectedAssistantId, setSelectedAssistantId] = useState('');
  return (
    <CaptainAssistantContext.Provider value={{ selectedAssistantId, setSelectedAssistantId }}>
      {children}
    </CaptainAssistantContext.Provider>
  );
};

export const useCaptainAssistant = () => {
  const ctx = useContext(CaptainAssistantContext);
  if (!ctx) throw new Error('useCaptainAssistant must be used inside CaptainAssistantProvider');
  return ctx;
};
