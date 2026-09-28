import axios from "axios";

interface WasabiS3 {
    uuid?: string;
    type?: string;
    contentType?: string;
    filename: string;
}
export const sendPreAssignedUrl = ({ uuid, type, filename, contentType }: WasabiS3): Promise<any> => {
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.MEDIA_PORT}/preassigned/url`;
        axios.post(_url, { uuid, type, filename, contentType })
            .then(response => {
                resolve(response.data);
            })
            .catch((error) => {
                reject(error)
            });
    })
}

export const mediaUrl = ({ uuid, type, filename }: WasabiS3): Promise<any> => {
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.MEDIA_PORT}/url`;
        axios.post(_url, { uuid, type, filename })
            .then(response => {
                resolve(response.data);
            })
            .catch((error: Error) => {
                reject(error)
            });
    })
}
