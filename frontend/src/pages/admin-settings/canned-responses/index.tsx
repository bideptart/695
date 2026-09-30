import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Search, Edit2, Trash2, ArrowUpDown, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { handleAlert } from '@/lib/utils';
import AddEditCannedResponse from './add-edit-canned-response';
import {
  listCannedResponses,
  createCannedResponse,
  updateCannedResponse,
  deleteCannedResponse,
  type CannedResponseRecord,
} from '@/services/api/canned-responses-api';

export interface CannedResponse {
  id: string;
  shortCode: string;
  content: string;
}

const toLocal = (r: CannedResponseRecord): CannedResponse => ({
  id: String(r.id),
  shortCode: r.short_code,
  content: r.content,
});

const QUERY_KEY = ['canned_responses'];

const CannedResponsesPage = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [drawerState, setDrawerState] = useState<boolean>(false);
  const [selectedResponse, setSelectedResponse] = useState<CannedResponse | null>(null);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState<boolean>(false);

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => listCannedResponses().then((res) => res.data.data.map(toLocal)),
  });

  const cannedData = data ?? [];

  const filteredData = useMemo(() => {
    if (!search.trim()) return cannedData;
    const q = search.toLowerCase();
    return cannedData.filter(
      (item) => item.shortCode.toLowerCase().includes(q) || item.content.toLowerCase().includes(q),
    );
  }, [cannedData, search]);

  const createMutation = useMutation({
    mutationFn: (payload: { short_code: string; content: string }) =>
      createCannedResponse(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      handleAlert({ text: 'Canned response added successfully', type: 'success' });
      handleCloseDrawer();
    },
    onError: () => handleAlert({ text: 'Failed to create canned response', type: 'error' }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: { short_code: string; content: string } }) =>
      updateCannedResponse(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      handleAlert({ text: 'Canned response updated successfully', type: 'success' });
      handleCloseDrawer();
    },
    onError: () => handleAlert({ text: 'Failed to update canned response', type: 'error' }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteCannedResponse(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      handleAlert({ text: 'Canned response deleted successfully', type: 'success' });
      setIsDeleteConfirmOpen(false);
      setSelectedResponse(null);
    },
    onError: () => handleAlert({ text: 'Failed to delete canned response', type: 'error' }),
  });

  const handleCloseDrawer = () => {
    setSelectedResponse(null);
    setDrawerState(false);
  };

  const handleSave = (response: CannedResponse) => {
    const payload = { short_code: response.shortCode, content: response.content };
    if (selectedResponse) {
      updateMutation.mutate({ id: Number(response.id), payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const handleDelete = () => {
    if (selectedResponse) {
      deleteMutation.mutate(Number(selectedResponse.id));
    }
  };

  return (
    <div className="flex h-full w-full flex-col bg-white">
      <div className="mx-auto w-full max-w-5xl p-8">
        <h1 className="mb-2 text-2xl font-semibold text-gray-900">Canned Responses</h1>
        <p className="mb-8 text-sm text-gray-500 max-w-3xl leading-relaxed">
          Canned Responses are pre-written reply templates that help you quickly respond to a
          conversation. Agents can type the '/' character followed by the shortcode to insert a
          canned response during a conversation.
        </p>

        <div className="mb-6 flex items-center justify-between">
          <div className="relative w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search canned response"
              className="w-full rounded bg-gray-50/50 py-2 pl-9 pr-4 text-sm border border-gray-100 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
          </div>
          <div className="flex items-center gap-4">
            <span className="text-sm text-gray-500 font-medium">
              {filteredData.length} canned response{filteredData.length !== 1 ? 's' : ''}
            </span>
            <Button
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-md h-9 px-4 text-sm font-medium"
              onClick={() => {
                setSelectedResponse(null);
                setDrawerState(true);
              }}
            >
              Add canned response
            </Button>
          </div>
        </div>

        <div className="canned-responses-table w-full overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="py-3 px-4 font-semibold text-[13px] text-gray-600 uppercase tracking-wider flex items-center gap-1">
                  SHORT CODE <ArrowUpDown className="h-3 w-3 text-gray-400" />
                </th>
                <th className="py-3 px-4 font-semibold text-[13px] text-gray-600 uppercase tracking-wider text-right w-32">
                  ACTIONS
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={2} className="py-8 text-center text-sm text-gray-400">
                    Loading…
                  </td>
                </tr>
              )}
              {!isLoading && filteredData.map((item) => (
                <tr key={item.id} className="border-b border-gray-50">
                  <td className="py-4 px-4">
                    <div className="flex flex-col gap-1">
                      <span className="text-sm font-medium text-gray-900">{item.shortCode}</span>
                      <span className="text-sm text-gray-500">{item.content}</span>
                    </div>
                  </td>
                  <td className="py-4 px-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        title="Edit"
                        onClick={() => {
                          setSelectedResponse(item);
                          setDrawerState(true);
                        }}
                        className="canned-edit-btn flex h-8 w-8 items-center justify-center rounded border border-gray-200 text-gray-500 transition-colors"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        title="Delete"
                        onClick={() => {
                          setSelectedResponse(item);
                          setIsDeleteConfirmOpen(true);
                        }}
                        className="canned-delete-btn flex h-8 w-8 items-center justify-center rounded border border-gray-200 text-gray-500 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!isLoading && filteredData.length === 0 && (
                <tr>
                  <td colSpan={2} className="py-8 text-center text-sm text-gray-500">
                    No canned responses found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {drawerState && (
        <AddEditCannedResponse
          drawerState={drawerState}
          setDrawerState={handleCloseDrawer}
          responseData={selectedResponse}
          onSave={handleSave}
        />
      )}

      <Dialog open={isDeleteConfirmOpen} onOpenChange={setIsDeleteConfirmOpen}>
        <DialogContent className="sm:max-w-[450px] p-6 gap-0" showCloseButton={false}>
          <div className="flex justify-between items-start mb-4">
            <DialogTitle className="text-lg font-semibold text-gray-900">
              Confirm deletion
            </DialogTitle>
            <button
              onClick={() => {
                setIsDeleteConfirmOpen(false);
                setSelectedResponse(null);
              }}
              className="text-gray-500 hover:text-gray-700 transition-colors mt-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <DialogDescription className="text-sm text-gray-600 mb-8">
            Are you sure to delete{' '}
            <span className="font-bold text-gray-900">{selectedResponse?.shortCode}</span>?
          </DialogDescription>

          <div className="flex justify-end gap-3 mt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setIsDeleteConfirmOpen(false);
                setSelectedResponse(null);
              }}
              className="bg-gray-100 hover:bg-gray-200 text-gray-800 font-medium px-5 h-9"
            >
              No, keep {selectedResponse?.shortCode}
            </Button>
            <Button
              type="button"
              onClick={handleDelete}
              disabled={deleteMutation.isPending}
              className="bg-[#e8455e] hover:bg-[#d43e54] text-white font-medium px-5 h-9 border-none"
            >
              Yes, delete {selectedResponse?.shortCode}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CannedResponsesPage;
