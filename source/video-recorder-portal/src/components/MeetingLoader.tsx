const MeetingLoader = ({ label }: { label: string }) => {
  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center gap-3 bg-black text-white">
      <div className="w-10 h-10 rounded-full border-4 border-white/30 border-t-emerald-400 animate-spin" />
      <p className="text-sm">{label}</p>
    </div>
  );
};

export default MeetingLoader;
