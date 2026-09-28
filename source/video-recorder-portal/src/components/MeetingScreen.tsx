import logo from '@/assets/logo.png';
import { useJitsi } from '@/hooks/use-jitsi';
import VideoTile from './VideoTile';

const MeetingScreen = () => {
  const {
    roomCode,
    localAudioTrack,
    localVideoTrack,
    remoteTracks,
    participantsIds,
    dominantSpeaker,
    currentActiveScreenShareId,
    meetingName,
  } = useJitsi();

  const remoteIds = Array.from(participantsIds);

  return (
    <main className="meeting-page">
      <header className="meeting-header">
        <div className="meeting-brand">
          <img src={logo} alt="MyCountryMobile" className="meeting-logo" />
          <div>
            <p className="meeting-title">During Meet</p>
            <p className="meeting-subtitle">Meeting code: {roomCode}</p>
          </div>
        </div>
        <div className="meeting-meta">
          <p>{meetingName || 'Live Meeting'}</p>
          <p>{remoteIds.length + 1} participants</p>
        </div>
      </header>

      <section className="meeting-content">
        {currentActiveScreenShareId && remoteTracks[currentActiveScreenShareId]?.desktop ? (
          <div className="meeting-spotlight">
            <VideoTile
              name="Screen Share"
              videoTrack={remoteTracks[currentActiveScreenShareId]?.desktop}
              audioTrack={remoteTracks[currentActiveScreenShareId]?.audio}
              isDominant={true}
            />
          </div>
        ) : null}

        <div className={`meeting-grid ${currentActiveScreenShareId ? 'meeting-grid-secondary' : ''}`}>
          <VideoTile
            name="You"
            videoTrack={localVideoTrack}
            audioTrack={localAudioTrack}
            isLocal={true}
            isDominant={dominantSpeaker === ''}
          />

          {remoteIds.map((participantId) => {
            const bucket = remoteTracks[participantId] || {};
            const displayName = `Participant ${participantId.slice(0, 6)}`;
            const preferredVideo = bucket.desktop || bucket.camera;

            if (currentActiveScreenShareId && participantId === currentActiveScreenShareId) {
              return null;
            }

            return (
              <VideoTile
                key={participantId}
                name={displayName}
                videoTrack={preferredVideo}
                audioTrack={bucket.audio}
                isDominant={dominantSpeaker === participantId}
              />
            );
          })}
        </div>
      </section>
    </main>
  );
};

export default MeetingScreen;
