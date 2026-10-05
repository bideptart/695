import { showErrorToast } from "@/Widgets/Toaster";
import Spinner from "../Spinner";

const PlayAudioFile = ({
  srcUrl = "",
  setIsLoadAudioFile,
  isLoadAudioFile,
}: any) => {
  if (!srcUrl) return showErrorToast("Audio file not found");
  const handleMetadataLoaded = () => {
    setIsLoadAudioFile(false);
  };

  console.log(isLoadAudioFile, "isLoadAudioFile");

  return (
    <>
      {isLoadAudioFile && <Spinner />}
      <div className="max-w-md mx-auto p-4 bg-white rounded-2xl shadow-lg mt-10">
        {/* <AudioPlayer srcUrl={srcUrl} setIsLoadAudioFile={setIsLoadAudioFile} /> */}

        <audio
          controls
          src={srcUrl || ""}
          preload="metadata"
          className="w-full h-10"
          onLoadedMetadata={handleMetadataLoaded}
          // style={{ display: isLoadAudioFile ? "none" : "block" }}
        />
      </div>
    </>
  );
};

export default PlayAudioFile;
