
const VideoPlayerModal = ({ link }: { link: string }) => {
    console.log(link, 'linklink');

    return (
        <div className="flex justify-center">
            <video src={link} controls width={"100%"} height={"100%"} />
        </div>
    )
}

export default VideoPlayerModal