//@ts-nocheck
import { JSX, useEffect, useRef, useState } from "react";
import { useSelector, useDispatch } from "react-redux";
import { useMutation } from "@tanstack/react-query";
import conf from "../../conf";
import { MAX_FILE_SIZE, validateFileSize } from "../../utils";
import { mediaUploadUrl } from "./action";
import { Icon } from "../../assets";
import TextInput from "../TextInput";
import Dialog from "../../Widgets/Dialog";
import FileCropper from "../../Widgets/FileCropper";
import { showErrorToast } from "../../Widgets/Toaster";

const ProfileUpload: JSX.Element = () => {
  const [showCropperDialog, setShowCropperDialog] = useState(false);
  const [image, setImage] = useState(null);
  const [userProfile, setUserProfile] = useState("");
  const [fileName, setFileName] = useState(null);
  const fileRef = useRef(null);
  const [imagePreview, setImagePreview] = useState(null);
  const cropperUploadRef = useRef(null);
  const { auth } = useSelector((state: any) => state["user"]?.user);
  const handleOpenFileManager = () => fileRef?.current?.click();
  const dispatch = useDispatch();
  const { userInfo = null } = useSelector(({ user }) => user || {});
  const imageSrcUrl = `${conf.VITE_API_BASE_URL}/api/media/${auth?.company_uuid}/profile/${userInfo?.profile}`;

  const handleChangeFile = (e) => {
    const file = e.target?.files?.[0];
    const fileSizeValid = validateFileSize(MAX_FILE_SIZE, file);
    if (!fileSizeValid) return;
    else if (!file) return showErrorToast("Select a image to update");
    else if (!file?.type.startsWith("image/")) {
      return showErrorToast(
        "File type is invalid. Only jpg, jpeg and png file types are accepted."
      );
    }
    setFileName(file?.name);
    const reader = new FileReader();
    reader.onload = () => {
      setImage(reader.result);
    };
    reader?.readAsDataURL(e.target.files[0]);
    setShowCropperDialog(true);
  };

  useEffect(() => {
    return () => {
      if (imagePreview) {
        URL.revokeObjectURL(imagePreview);
      }
    };
  }, [imagePreview]);

  const { mutateAsync: uploadMediaMutate, isPending: uploadMediaLoad } =
    useMutation({
      mutationKey: ["mediaUploadUrl"],
      mutationFn: mediaUploadUrl,
    });

  const handleUpload = async () => {
    if (!cropperUploadRef?.current) return;
    const blobUrl = cropperUploadRef?.current?.getCropData();

    const response = await fetch(blobUrl);
    const blob = await response.blob();

    const file = new File([blob], fileName, { type: blob.type });
    setImagePreview(blobUrl);

    if (file) {
      const uploadMediaResponse = await uploadMediaMutate({
        uuid: auth?.company_uuid,
        type: "profile",
        contentType: file?.type || "image/png",
        filename: file?.name,
      });

      if (uploadMediaResponse?.data?.success) {
        const { uuid = "", filename = "" } =
          uploadMediaResponse?.data?.data || {};
        const uploadurl = uploadMediaResponse?.data?.data?.url;
        const uploadFileResponse = await fetch(uploadurl, {
          method: "PUT",
          body: file,
        });
        if (uploadFileResponse.status === 200) {
          setUserProfile(filename);
        }
      }
    }
  };

  return (
    <div className="flex flex-col mt-4 gap-1">
      <div className={`flex flex-col`}>
        <div
          className="w-12 h-12 relative m-auto"
          onClick={handleOpenFileManager}
        >
          {userInfo?.profile ? (
            <img
              src={imageSrcUrl}
              alt="profile"
              className="rounded-full w-full h-full object-contain cursor-pointer"
              loading="lazy"
            />
          ) : imagePreview ? (
            <img
              src={imagePreview}
              alt="Selected Preview"
              className="rounded-full w-full h-full object-contain cursor-pointer"
              loading="lazy"
            />
          ) : (
            <div className="bg-grey-500 rounded-full p-2 flex items-center justify-center">
              <Icon
                name="User"
                className="w-full h-full rounded-full text-white font-semibold cursor-pointer"
              />
            </div>
          )}

          {/* <span className="flex w-3 h-3 absolute right-0 bottom-0 bg-green rounded-full">
            &nbsp;
          </span> */}

          {/* Edit */}
          {/* <span className="absolute right-0 bottom-0 bg-red hover:bg-red/80 rounded-full w-4 h-4 p-0.5 cursor-pointer">
            <PenLine className="w-full h-full text-white" />
          </span> */}
          {/* Edit */}
        </div>

        <TextInput
          extraClasses="text-sm"
          id="file-upload"
          type="file"
          mainClasses="hidden"
          accept="image/*"
          ref={fileRef}
          onChange={handleChangeFile}
        />
      </div>
      <Dialog
        {...{
          title: "Crop Image",
          show: showCropperDialog,
          onClose: () => {
            setShowCropperDialog(false);
            setImage(null);
          },
          isProfileSelector: true,
          mainClass: "text-sm",
          onSubmit: () => {
            setShowCropperDialog(false);
            handleUpload();
          },
        }}
      >
        <FileCropper
          {...{
            image,
          }}
          ref={cropperUploadRef}
        />
      </Dialog>
    </div>
  );
};

export default ProfileUpload;
