<?php
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    echo 'Run';
    exit;
}
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $data = json_decode(file_get_contents('php://input'), true);

    $url = $data['url'] ?? '';
    $deviceToken = $data['device_token'] ?? '';
    $voipApnsTopic = $data['voip_apns_topic'] ?? '';
    $input = $data['input'] ?? [];

    if (empty($deviceToken)) {
        echo json_encode(["status" => "error", "message" => "Missing device token"]);
        exit;
    }
    
    $result = sendIosVoipNotification($url, $deviceToken, $voipApnsTopic, $input);

    if (empty($result)) {
        echo json_encode(['status' => true, 'response' => $result]);
        exit;
    } else {
        echo json_encode(['status' => false, 'response' => $result]);
        exit;
    }
}

function sendIosVoipNotification($url, $deviceToken, $voipApnsTopic, $input = [])
{
    $body['aps'] = array(
        'content-available' => 1,
        'callerId' => $input['callerId'],
        'extension' => $input['extension'],
        'type' => $input['type'],
    );
    $headers = array(
        "apns-topic: $voipApnsTopic",
        "apns-push-type: voip",
    );
    // $pemFile = __DIR__ . '/Callmama-VoIP-Distribution.pem';
    $pemFile = __DIR__ . '/../CallMAMA/callmama-notification-api/public/Callmama-VoIP-Distribution.pem';
    $url = "$url/$deviceToken";

    if (defined("CURL_VERSION_HTTP2") && (curl_version()["features"] & CURL_VERSION_HTTP2) !== 0) {
        $ch = curl_init();
        curl_setopt_array($ch, [
            CURLOPT_URL => $url,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POSTFIELDS => json_encode($body),
            CURLOPT_SSLCERT => $pemFile,
            CURLOPT_SSLCERTPASSWD => "",
            CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_2_0,
            CURLOPT_HTTPHEADER => $headers,
        ]);
        $res = curl_exec($ch);
        if ($res === false) {
            return curl_error($ch);
        }
        curl_close($ch);
        // return true;
        return $res;
    } else {
        return false;
    }
}