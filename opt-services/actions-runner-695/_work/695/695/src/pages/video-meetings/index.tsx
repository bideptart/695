import { SuspenseOutlet } from '@/components/custom/route-suspense';
import Sidebar, { MobileNav } from './sidebar';
import '@/styles/video-redesign.css';
import './hub/hub.css';

/**
 * Video Meetings hub layout: the prototype's Meetings sidebar beside the main
 * column (695's own header and app rail stay; the prototype's navbar and icon
 * rail are not ported). Sidebar and main scroll independently; the page itself
 * never scrolls.
 */
const VideoMeetings = () => (
  <div className="vmx vmx-hub">
    <Sidebar />
    <div className="vmx-hub-column">
      <MobileNav />
      <main className="vmx-main">
        <SuspenseOutlet />
      </main>
    </div>
  </div>
);

export default VideoMeetings;
