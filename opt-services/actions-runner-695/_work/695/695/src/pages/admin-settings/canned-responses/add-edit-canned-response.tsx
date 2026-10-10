import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import type { CannedResponse } from './index';
import { handleAlert } from '@/lib/utils';
import { X } from 'lucide-react';

interface AddEditCannedResponseProps {
  drawerState: boolean;
  setDrawerState: (val: boolean) => void;
  responseData: CannedResponse | null;
  onSave: (response: CannedResponse) => void;
}

const AddEditCannedResponse: React.FC<AddEditCannedResponseProps> = ({
  drawerState,
  setDrawerState,
  responseData,
  onSave,
}) => {
  const [shortCode, setShortCode] = useState('');
  const [content, setContent] = useState('');

  useEffect(() => {
    if (responseData) {
      setShortCode(responseData.shortCode);
      setContent(responseData.content);
    } else {
      setShortCode('');
      setContent('');
    }
  }, [responseData, drawerState]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shortCode.trim()) {
      handleAlert({ text: 'Short code is required', type: 'error' });
      return;
    }
    if (!content.trim()) {
      handleAlert({ text: 'Content is required', type: 'error' });
      return;
    }

    const newResponse: CannedResponse = {
      id: responseData?.id || Date.now().toString(),
      shortCode: shortCode.trim(),
      content: content.trim(),
    };

    onSave(newResponse);
  };

  return (
    <Dialog open={drawerState} onOpenChange={setDrawerState}>
      <DialogContent className="sm:max-w-[500px] p-6 gap-0" showCloseButton={false}>
        <div className="flex justify-between items-start mb-2">
          <DialogTitle className="text-lg font-semibold text-gray-900">
            {responseData ? 'Edit canned response' : 'Add canned response'}
          </DialogTitle>
          <button
            onClick={() => setDrawerState(false)}
            className="text-gray-500 hover:text-gray-700 transition-colors mt-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <DialogDescription className="text-sm text-gray-500 mb-6 leading-relaxed">
          Canned Responses are predefined reply templates which can be used to quickly send out replies to conversations.
        </DialogDescription>

        <form id="canned-response-form" onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Label htmlFor="shortCode" className="text-sm font-medium text-gray-900">
              Short code
            </Label>
            <input
              id="shortCode"
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value)}
              placeholder="Please enter a short code."
              className="w-full rounded-lg bg-gray-50 px-3 py-2.5 text-sm outline-none border border-transparent focus:border-gray-200 focus:bg-white focus:ring-2 focus:ring-gray-100 transition-all placeholder:text-gray-400"
              autoComplete="off"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="content" className="text-sm font-medium text-gray-900">
              Message
            </Label>
            <textarea
              id="content"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Please write the message you want to save as a template to use later."
              className="min-h-[140px] w-full resize-none rounded-lg bg-gray-50 px-3 py-3 text-sm outline-none border border-transparent focus:border-gray-200 focus:bg-white focus:ring-2 focus:ring-gray-100 transition-all placeholder:text-gray-400"
            />
          </div>
        </form>

        <div className="mt-8 flex justify-end gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setDrawerState(false)}
            className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium px-5"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="canned-response-form"
            className="bg-blue-400 hover:bg-blue-500 text-white font-medium px-5"
          >
            Submit
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default AddEditCannedResponse;
