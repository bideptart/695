import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/request-error-redaction';

const emojis = ["😞", "😑", "😐", "😀", "😍"];

export const CSATSurveyPage = () => {
  const { conversationId } = useParams();
  const [searchParams] = useSearchParams();
  
  const initialRating = searchParams.get('rating') ? parseInt(searchParams.get('rating') as string, 10) : null;
  
  const [rating, setRating] = useState<number | null>(initialRating);
  const [feedback, setFeedback] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!rating) return;
    
    setIsSubmitting(true);
    setError(null);
    
    try {
      // Use a relative path so Vite proxies /api/* → localhost:3002 (inbox-api).
      // This works whether accessed via localhost or through an ngrok tunnel
      // since the request stays on the same origin and the proxy handles routing.
      const baseUrl = '';
      
      // We use a clean axios instance here to avoid sending the Bearer token
      // because this is an unauthenticated public route.
      await axios.post(`${baseUrl}/api/conversations/${conversationId}/csat_response`, {
        rating,
        feedback_message: feedback
      });
      
      setIsSubmitted(true);
    } catch (err) {
      console.error(errorText(err));
      setError('Something went wrong. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSubmitted) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white max-w-md w-full rounded-2xl shadow-sm border border-gray-100 p-8 text-center">
          <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-6 text-3xl">
            ✓
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Thank you!</h2>
          <p className="text-gray-500">Your feedback has been submitted successfully.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white max-w-md w-full rounded-2xl shadow-sm border border-gray-100 p-8">
        <h2 className="text-2xl font-bold text-gray-900 mb-2 text-center">Rate your experience</h2>
        <p className="text-gray-500 text-center mb-8">How would you rate the conversation?</p>
        
        <div className="flex justify-between mb-8">
          {emojis.map((emoji, index) => {
            const currentRating = index + 1;
            const isSelected = rating === currentRating;
            
            return (
              <button
                key={currentRating}
                onClick={() => setRating(currentRating)}
                className={`text-4xl transition-all duration-200 hover:scale-110 ${
                  isSelected ? 'scale-125 opacity-100' : 'opacity-50 hover:opacity-80'
                }`}
                title={`Rate ${currentRating}`}
              >
                {emoji}
              </button>
            );
          })}
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Any additional feedback? (Optional)
            </label>
            <textarea 
              rows={4}
              placeholder="Tell us what you think..."
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              className="w-full resize-none rounded-md border border-gray-300 p-3 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          {error && <p className="text-red-500 text-sm">{error}</p>}

          <Button 
            className="w-full h-12 text-lg" 
            onClick={handleSubmit}
            disabled={!rating || isSubmitting}
          >
            {isSubmitting ? 'Submitting...' : 'Submit Feedback'}
          </Button>
        </div>
      </div>
    </div>
  );
};
