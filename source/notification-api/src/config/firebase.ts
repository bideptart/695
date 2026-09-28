
import admin from "firebase-admin";
import serviceAccount from "../config/firebaseServiceAccountKey.json";

//const serviceAccount = require(path.join(__dirname, "../config/firebaseServiceAccountKey.json"));
//const serviceAccount = JSON.parse(secret.FIREBASE_PUSH_CONFIG || '{}');
console.log("Firebase Service Account Loaded");

// Map JSON keys (snake_case) to firebase-admin ServiceAccount (camelCase)
const serviceAccountKey: admin.ServiceAccount = {
    projectId: (serviceAccount as any).project_id,
    privateKey: (serviceAccount as any).private_key,
    clientEmail: (serviceAccount as any).client_email,
};

if (!admin.apps.length) {
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccountKey),
    });
}

export default admin;
