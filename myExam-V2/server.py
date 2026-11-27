#!/usr/bin/env python3
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DETAILS_PATH = os.path.join(BASE_DIR, 'data', 'answerDetails.json')


def load_records():
    try:
        with open(DETAILS_PATH, 'r', encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        return [data]
    return []


def save_records(records):
    os.makedirs(os.path.dirname(DETAILS_PATH), exist_ok=True)
    with open(DETAILS_PATH, 'w', encoding='utf-8') as f:
        json.dump(records, f, ensure_ascii=False, indent=2)
        f.write('\n')


class ExamHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if self.path.split('?', 1)[0] == '/api/answerDetails':
            self.send_json(load_records())
            return
        super().do_GET()

    def do_POST(self):
        if self.path.split('?', 1)[0] != '/api/answerDetails':
            self.send_error(404)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            record = json.loads(self.rfile.read(length).decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            self.send_error(400, 'Invalid JSON')
            return
        if not isinstance(record, dict):
            self.send_error(400, 'Record must be an object')
            return

        records = load_records()
        result_id = str(record.get('examResultId', ''))
        records = [item for item in records if str(item.get('examResultId', '')) != result_id]
        records.insert(0, record)
        save_records(records)
        self.send_json({'ok': True, 'count': len(records)})

    def send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    host = os.environ.get('HOST', '0.0.0.0')
    port = int(os.environ.get('PORT', '8000'))
    server = ThreadingHTTPServer((host, port), ExamHandler)
    print('Serving %s at http://%s:%d/' % (BASE_DIR, host, port))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()