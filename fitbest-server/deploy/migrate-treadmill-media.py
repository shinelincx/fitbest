"""Scan ThinkFIT's treadmill catalog and copy its MP4s to Fitbest's media storage."""

import argparse
from collections import defaultdict
from getpass import getpass
from html.parser import HTMLParser
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import re
import shutil
import sys
from tempfile import TemporaryFile
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPCookieProcessor, HTTPRedirectHandler, Request, build_opener
from uuid import NAMESPACE_URL, uuid5


LEGACY = "https://www.thinkfiter.com"
LEGACY_MEDIA_HOSTS = {"fitlog-upload.oss-accelerate.aliyuncs.com", "fitlog-upload.oss-cn-shanghai.aliyuncs.com",
                      "fitlog-video.oss-cn-hangzhou.aliyuncs.com"}
MAX_VIDEO_BYTES = 4 * 1024 ** 3


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Form(HTMLParser):
    def __init__(self, markup):
        super().__init__(convert_charrefs=True)
        self.fields = defaultdict(list)
        self.textareas = defaultdict(str)
        self.images = []
        self.select = None
        self.textarea = None
        self.feed(markup)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'input' and 'name' in attrs:
            if attrs.get('type') != 'checkbox' or 'checked' in attrs:
                self.fields[attrs['name']].append(attrs.get('title') if attrs.get('type') == 'checkbox' else attrs.get('value', ''))
        elif tag == 'select':
            self.select = attrs.get('name')
        elif tag == 'option' and self.select and 'selected' in attrs:
            self.fields[self.select].append(attrs.get('value', ''))
        elif tag == 'textarea':
            self.textarea = attrs.get('name')
        elif tag in ('img', 'image'):
            self.images.append(attrs)

    def handle_endtag(self, tag):
        if tag == 'select':
            self.select = None
        elif tag == 'textarea':
            self.textarea = None

    def handle_data(self, data):
        if self.textarea:
            self.textareas[self.textarea] += data

    def get(self, name, fallback=''):
        values = self.fields.get(name)
        return values[0].strip() if values and values[0] else fallback

    def image(self):
        return next((img['src'] for img in self.images if img.get('src', '').startswith('https://')), None)


def request(opener, url, method='GET', data=None, headers=None, timeout=30):
    return opener.open(Request(url, data=data, headers=headers or {}, method=method), timeout=timeout)


def legacy_text(opener, path):
    with request(opener, LEGACY + path) as response:
        if urlsplit(response.url).hostname != urlsplit(LEGACY).hostname:
            raise ValueError('旧后台返回了非预期地址')
        return response.read().decode('utf-8')


def key(kind, identifier):
    return f'thinkfit:100:{kind.lower()}:{identifier}'


def row(kind, identifier, content, note):
    source = key(kind, identifier)
    return {'id': str(uuid5(NAMESPACE_URL, source)), 'kind': kind, 'sourceKey': source, 'sourceNote': note, 'content': content}


def read_video(opener, kind, identifier, area):
    form = Form(legacy_text(opener, f'/cpadmin.php/{area}/editvideoshow/vid/{identifier}.html'))
    title, url = form.get('title'), form.get('url')
    if not title or not url:
        raise ValueError(f'{key(kind, identifier)} 缺少标题或视频地址')
    parts = Form(legacy_text(opener, f'/cpadmin.php/{area}/editburdeshow/vid/{identifier}.html'))
    segments = []
    source_segments = {field: parts.fields[field] for field in ('name[]', 'timeslist[]', 'speed[]', 'drag[]')}
    bad_segments = len({len(values) for values in source_segments.values()}) > 1
    for values in zip(*source_segments.values()):
        name, seconds, speed, incline = values
        try:
            segment = {'title': name.strip()[:120] or f'分段 {len(segments) + 1}', 'seconds': int(seconds),
                       'speedKph': float(speed), 'inclinePercent': float(incline)}
            if not 0 < segment['seconds'] <= 21600 or not 0 <= segment['speedKph'] <= 25 or not -10 <= segment['inclinePercent'] <= 30:
                raise ValueError('分段超出范围')
            segments.append(segment)
        except (ValueError, TypeError):
            bad_segments = True
    minutes = form.get('longtime')
    duration = round(float(minutes) * 60) if minutes and re.fullmatch(r'\d+(?:\.\d+)?', minutes) else None
    coach = form.get('drillid')
    coach = coach if coach.isdigit() and coach != '0' else None
    note = f'旧库 VIP={form.get("isvip", "未知")}，限免={form.get("viptime", "未知")}。时长来自旧库分钟字段。'
    if coach:
        note += f' 视频编辑页选择教练 #{coach}。'
    if kind == 'SCENIC':
        note += ' 以 6 km/h 作为首版标定速度，请在预览时校准。'
    if bad_segments or (duration and sum(part['seconds'] for part in segments) > duration):
        note += ' 旧分段含异常值或总时长超出视频，请人工核对。'
        segments = []
    content = {'title': title[:200], 'description': ' '.join(form.textareas['describe'].split())[:5000],
               'machineType': 'treadmill', 'imageUrl': form.image(), 'sortOrder': int(form.get('sort', '0')),
               'durationSeconds': duration, 'tags': [tag.strip()[:40] for tag in form.fields['tagid[]'] if tag and tag.strip()][:20]}
    if kind == 'SCENIC':
        content['referenceKph'] = 6
    if coach:
        content['coachId'] = str(uuid5(NAMESPACE_URL, key('COACH', coach)))
    return {**row(kind, identifier, content, note), 'sourceUrl': url, 'sourceSegments': source_segments}, coach, segments


def scan():
    opener = build_opener(HTTPCookieProcessor(CookieJar()))
    legacy_text(opener, '/cpadmin.php')
    user = os.environ.get('THINKFIT_LEGACY_USER') or input('旧后台账号: ').strip()
    password = os.environ.get('THINKFIT_LEGACY_PASSWORD') or getpass('旧后台密码: ')
    with request(opener, LEGACY + '/index.php/login/checklogin.html', 'POST',
                 urlencode({'username': user, 'password': password}).encode(),
                 {'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded'}) as response:
        if json.load(response).get('res') != 'success':
            raise ValueError('旧后台登录失败')
    legacy_text(opener, '/index.php/index/islogin')
    legacy_text(opener, '/cpadmin.php/index/index/brandid/100.html')
    videos, courses, coaches = [], [], {}
    for kind, area in (('VOD', 'video'), ('SCENIC', 'realvideo')):
        home = f'/cpadmin.php/{area}/videolist/vtypeid/1.html'
        first = legacy_text(opener, home)
        total = re.search(r'class="allnum">\s*(\d+)', first)
        if not total:
            raise ValueError(f'无法读取 {kind} 跑步机目录数量')
        pages = {int(page) for page in re.findall(r'[?&](?:amp;)?page=(\d+)', first)}
        markup = first + ''.join(legacy_text(opener, f'{home}?page={n}') for n in range(2, max(pages or {1}) + 1))
        ids = list(dict.fromkeys(re.findall(r'editvideoshow/vid/(\d+)\.html', markup, re.I)))
        if len(ids) != int(total[1]):
            raise ValueError(f'{kind} 目录显示 {total[1]} 条，实际读到 {len(ids)} 条')
        print(f'{kind} 目录核对 {len(ids)} 条', flush=True)
        for identifier in ids:
            video, coach, segments = read_video(opener, kind, identifier, area)
            videos.append(video)
            if coach and coach not in coaches:
                form = Form(legacy_text(opener, f'/cpadmin.php/drill/drillshow/did/{coach}.html'))
                name = form.get('name')
                if not name:
                    raise ValueError(f'旧库教练 #{coach} 缺少名称')
                coaches[coach] = row('COACH', coach, {'title': name[:200], 'description': form.textareas['note'][:5000],
                                                       'imageUrl': form.image()}, '旧库教练档案。')
            if kind == 'VOD' and coach:
                content = video['content']
                courses.append(row('COURSE', identifier, {**content, 'videoId': video['id'], 'segments': segments},
                                   '根据旧点播视频的教练与分段生成的课程草稿，请运营核对。' + video['sourceNote']))
    return list(coaches.values()) + videos + courses


def write_manifest(path, rows):
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_text(json.dumps({'rows': rows}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temp.replace(path)


def copy(path, api):
    rows = json.loads(path.read_text(encoding='utf-8'))['rows']
    endpoint = urlsplit(api)
    if (endpoint.scheme != 'https' and not (endpoint.scheme == 'http' and endpoint.hostname in ('localhost', '127.0.0.1'))
            or not endpoint.hostname or endpoint.username or endpoint.query or endpoint.fragment):
        raise ValueError('请填写 HTTPS API 地址，本机验收可使用 localhost HTTP')
    token = os.environ.get('FITBEST_ADMIN_TOKEN') or getpass('Fitbest 平台管理员会话令牌: ')
    transport = build_opener(NoRedirect())
    prefix = api.rstrip('/') + '/admin/system/equipment-content'

    def post(route, payload=None):
        headers = {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'}
        with request(transport, prefix + route, 'POST', json.dumps(payload).encode(), headers) as response:
            return json.load(response)

    with request(transport, prefix, headers={'Authorization': f'Bearer {token}'}) as response:
        existing = {entry['sourceKey']: entry['draft']['mediaId'] for entry in json.load(response)['entries']
                    if entry.get('sourceKey') and entry['draft'].get('mediaId')}
    failed = 0
    for item in rows:
        if item['kind'] not in ('VOD', 'SCENIC') or item['content'].get('mediaId'):
            continue
        try:
            if item['sourceKey'] in existing:
                item['content']['mediaId'] = existing[item['sourceKey']]
                write_manifest(path, rows)
                continue
            pending = item.get('pendingMediaId')
            if pending:
                try:
                    post(f'/media/{pending}/complete')
                    item['content']['mediaId'] = item.pop('pendingMediaId')
                    write_manifest(path, rows)
                    continue
                except HTTPError as error:
                    if error.code != 409:
                        raise
                    item.pop('pendingMediaId')
            source = item['sourceUrl']
            origin = urlsplit(source)
            if (origin.scheme != 'https' or origin.hostname not in LEGACY_MEDIA_HOSTS or origin.username
                    or origin.port not in (None, 443) or not origin.path.lower().endswith('.mp4')):
                raise ValueError('旧视频地址不属于已核对的 HTTPS MP4 来源')
            with TemporaryFile() as file, request(transport, source, timeout=90) as response:
                size = int(response.headers.get('Content-Length', 0))
                if not 0 < size <= MAX_VIDEO_BYTES or response.headers.get_content_type() not in ('video/mp4', 'application/octet-stream'):
                    raise ValueError('源文件不是允许大小的 MP4')
                shutil.copyfileobj(response, file, 1024 * 1024)
                if file.tell() != size:
                    raise ValueError('源视频下载不完整')
                file.seek(0)
                if file.read(8)[4:] != b'ftyp':
                    raise ValueError('源文件没有 MP4 文件头')
                file.seek(0)
                intent = post('/media', {'contentType': 'video/mp4', 'byteCount': size})
                item['pendingMediaId'] = intent['id']
                write_manifest(path, rows)
                upload = urlsplit(intent['url'])
                if upload.scheme != 'https' and not (upload.scheme == 'http' and endpoint.hostname in ('localhost', '127.0.0.1')):
                    raise ValueError('对象存储上传地址必须使用 HTTPS')
                with request(transport, intent['url'], 'PUT', file, {'Content-Length': str(size),
                             'Content-Type': 'video/mp4', 'If-None-Match': '*'}, timeout=120):
                    pass
                post(f'/media/{intent["id"]}/complete')
                item['content']['mediaId'] = item.pop('pendingMediaId')
                write_manifest(path, rows)
                print(f'{item["sourceKey"]} 已复制 {size:,} 字节', flush=True)
        except (ValueError, URLError, OSError, KeyError) as error:
            detail = f'HTTP {error.code}' if isinstance(error, HTTPError) else str(error).split('?')[0]
            print(f'{item["sourceKey"]} 失败: {detail}', file=sys.stderr, flush=True)
            failed += 1
    if failed:
        raise ValueError(f'{failed} 条视频尚未复制，重新运行会跳过已完成项')


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest='command', required=True)
    scan_parser = commands.add_parser('scan', help='只读扫描旧跑步机目录，生成迁移清单')
    scan_parser.add_argument('manifest', type=Path)
    copy_parser = commands.add_parser('copy', help='将清单中的 MP4 复制到 Fitbest 对象存储')
    copy_parser.add_argument('manifest', type=Path)
    copy_parser.add_argument('--api', required=True, help='Fitbest API 根地址，包含 /api/v1')
    args = cli.parse_args()
    if args.command == 'scan':
        if args.manifest.exists():
            raise ValueError('目标清单已存在，请使用新文件名')
        rows = scan()
        write_manifest(args.manifest, rows)
        print(f'已生成 {len(rows)} 条清单记录。')
    else:
        copy(args.manifest, args.api)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, URLError, OSError) as error:
        sys.exit(f'迁移失败: {error}')
