"""Deploy with modal deploy cloud/worker.py. Only the Meet adapter runs."""
import modal
import os

app = modal.App("laia-atas")
profile = modal.Volume.from_name("laia-meet-browser")

rev = "2b59e3e36a197356613a9e0b9ad78d6e3452960d"
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("chromium", "chromium-driver", "xvfb", "xauth", "ffmpeg", "pulseaudio", "xclip", "curl", "libgl1", "fonts-liberation")
    .run_commands("ln -s /usr/bin/chromedriver /usr/local/bin/chromedriver",
                  "mkdir -p /attendee /etc/chromium/policies/managed",
                  "ln -s /tmp/attendee-chrome-policies.json /etc/chromium/policies/managed/attendee.json",
                  f"curl -fsSL https://codeload.github.com/attendee-labs/attendee/tar.gz/{rev} | tar -xz --strip-components=1 -C /attendee")
    .pip_install("faster-whisper==1.2.1", "numpy==2.1.3", "scipy==1.15.3", "Django==5.2.20",
                 "django-allauth==65.1.0", "django-concurrency==2.6.0", "django-extensions==3.2.3",
                 "django-storages", "djangorestframework", "drf-spectacular", "django-csp", "redis",
                 "cryptography", "pyjwt", "requests", "celery", "boto3", "python-dotenv", "pyvirtualdisplay",
                 "selenium==4.27.1", "websockets==14.1", "opencv-python-headless==4.10.0.84",
                 "pydub","pyotp","kubernetes","psycopg2-binary","python-json-logger","sentry-sdk")
    .env({"PYTHONPATH":"/attendee","DJANGO_SETTINGS_MODULE":"attendee.settings.development",
          "REDIS_URL":"redis://localhost:6379/5","ENABLE_CHROME_SANDBOX":"false",
          "MASK_TRANSCRIPT_IN_LOGS":"true","SE_OFFLINE":"true","HF_HUB_DISABLE_XET":"1"})
    .run_commands("mkdir -p /small && for part in config.json model.bin tokenizer.json vocabulary.txt; do curl -fsSL --retry 3 https://huggingface.co/Systran/faster-whisper-small/resolve/main/$part -o /small/$part || exit 1; done")
    .pip_install("jsonpatch==1.33","signxml==4.5.1","tldextract==5.3.0","lxml==6.1.1")
    .run_commands("mkdir -p /etc/opt/chrome/policies/managed && ln -s /tmp/attendee-chrome-policies.json /etc/opt/chrome/policies/managed/attendee-chrome-policies.json")
)


def init():
    import secrets
    import django
    import logging
    from cryptography.fernet import Fernet
    logging.disable(logging.CRITICAL)
    os.environ["DJANGO_SECRET_KEY"] = secrets.token_urlsafe(48)
    os.environ["CREDENTIALS_ENCRYPTION_KEY"] = Fernet.generate_key().decode()
    django.setup()
    from bots.google_meet_bot_adapter import GoogleMeetBotAdapter
    return GoogleMeetBotAdapter


@app.function(image=image.apt_install("espeak-ng"), cpu=1, memory=3072, timeout=180)
def smoke():
    from faster_whisper import WhisperModel
    import subprocess
    import numpy as np
    from pyvirtualdisplay import Display
    sample = subprocess.check_output(["espeak-ng","-v","pt-br","-s","135","--stdout",
        "A reunião começou às três horas da tarde. A diretoria aprovou o projeto de inteligência artificial."])
    pcm = subprocess.check_output(["ffmpeg","-loglevel","error","-i","pipe:0","-ar","48000","-ac","1","-f","s16le","pipe:1"], input=sample)
    chunks = []
    bot = new_adapter("https://meet.google.com/abc-defg-hij",lambda e:None,lambda chunk:chunks.append(chunk))
    with Display(visible=0,size=(1280,720)):
        try:
            bot.init_driver()
            print("Chromium", bot.driver.capabilities["browserVersion"])
        finally:
            if bot.driver:
                bot.driver.quit()
    floats = np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768
    bot.process_mixed_audio_frame(bytes(4)+floats.tobytes())
    model = WhisperModel("/small",device="cpu",compute_type="int8",cpu_threads=2)
    result = " ".join(decode(model,b"".join(chunks)))
    print(result)
    assert "projeto" in result.lower() and "inteligência" in result.lower()

def new_adapter(link, message, audio):
    adapter = init()
    from bots.automatic_leave_configuration import AutomaticLeaveConfiguration
    from bots.per_participant_realtime_video_configuration import PerParticipantRealtimeVideoConfiguration
    from bots.models import RecordingViews

    def ignore(*args, **kwargs):
        pass

    return adapter(
        display_name="LaIA Transcrição", meeting_url=link, send_message_callback=message,
        add_mixed_audio_chunk_callback=audio, add_audio_chunk_callback=None,
        add_video_frame_callback=None, wants_any_video_frames_callback=None,
        add_per_participant_video_frame_callback=None, add_encoded_mp4_chunk_callback=None,
        upsert_caption_callback=None, upsert_chat_message_callback=ignore,
        add_participant_event_callback=ignore, bot_media_device_state_changed_by_other_participant_callback=ignore,
        automatic_leave_configuration=AutomaticLeaveConfiguration(
            waiting_room_timeout_seconds=300, only_participant_in_meeting_timeout_seconds=45),
        per_participant_realtime_video_configuration=PerParticipantRealtimeVideoConfiguration(),
        recording_view=RecordingViews.SPEAKER_VIEW, should_create_debug_recording=False,
        start_recording_screen_callback=None, stop_recording_screen_callback=None,
        video_frame_size=(1280,720), record_chat_messages_when_paused=False,
        disable_incoming_video=True, record_participant_speech_start_stop_events=False,
        google_meet_closed_captions_language=None, google_meet_bot_login_is_available=False,
        google_meet_bot_login_should_be_used=False, create_google_meet_bot_login_session_callback=ignore,
        modify_dom_for_video_recording=False, ui_interaction_mode="standard",
        room_sync_source_participant_configuration=None, media_capture_health_signal_callback=None,
    )


def attach_profile(bot):
    import shutil, tempfile, time
    from pathlib import Path
    directory=Path(tempfile.mkdtemp()) / "chrome"
    if not Path("/profile/chrome/Default").is_dir():
        raise RuntimeError("Missing dedicated Meet profile")
    shutil.copytree("/profile/chrome",directory,symlinks=True,
        ignore=shutil.ignore_patterns("Singleton*","DevToolsActivePort","Cache","Code Cache","GPUCache"))
    # Attendee looks up the English Meet controls. Speech stays in Portuguese.
    bot.meeting_url += "?hl=en"
    configure=bot.add_subclass_specific_chrome_options
    def options(opts):
        configure(opts)
        opts.add_argument("--user-data-dir="+str(directory))
        opts.add_argument("--lang=en-US")
    bot.add_subclass_specific_chrome_options=options
    def require_account():
        from bots.web_bot_adapter.ui_methods import UiLoginRequiredException
        for _ in range(30):
            if bot.join_now_button_is_present() and "@" in bot.driver.find_element("tag name","body").text:
                for button in bot.driver.find_elements("xpath", '//button[normalize-space(.)="Not now"]'):
                    if button.is_displayed():
                        button.click()
                        break
                return
            bot.look_for_login_required_element("name_input")
            time.sleep(1)
        raise UiLoginRequiredException("Check the dedicated Meet account","name_input")
    bot.fill_out_name_input=require_account

    # Some signed-in rooms only create audio elements after admission.
    # Check the actual audio stream after joining instead.
    bot.verify_expected_audio_configuration = lambda: None

    # Whisper needs no Meet captions. Wait for actual admission, without
    # depending on the availability of captions or the video settings menu.
    def wait_for_admission():
        from bots.web_bot_adapter.ui_methods import UiCouldNotLocateElementException
        started = time.time()
        step = "wait_for_admission"
        while time.time() - started < 300:
            if in_call(bot.driver):
                print("meet_controls_ready", flush=True)
                return
            bot.look_for_blocked_element(step)
            bot.look_for_denied_your_request_element(step)
            bot.check_if_in_waiting_room(step)
            bot.check_if_waiting_room_timeout_exceeded(started, step)
            time.sleep(1)
        raise UiCouldNotLocateElementException("Admission timed out", step, TimeoutError())
    bot.click_captions_button = wait_for_admission
    bot.disable_incoming_video_in_ui = lambda: None


def in_call(driver):
    return any(el.is_displayed() for el in driver.find_elements(
        "xpath", '//button[@jsname="CQylAd" or starts-with(@aria-label,"Leave call") or '
        'starts-with(@aria-label,"Leave meeting") or starts-with(@aria-label,"Sair da chamada") '
        'or .//*[normalize-space(.)="call_end"]]'
    ))


def monitor_output(pcm):
    """Read the isolated container's playback only when mixed frames are missing."""
    import subprocess, threading
    process = subprocess.Popen(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-f", "pulse", "-i", "@DEFAULT_MONITOR@",
         "-ac", "1", "-ar", "48000", "-f", "s16le", "pipe:1"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    def read():
        while chunk := process.stdout.read(9600):
            pcm.extend(chunk)
    threading.Thread(target=read, daemon=True).start()
    return process


def decode(model, pcm):
    import numpy as np
    from scipy.signal import resample_poly
    if len(pcm) < 48000:
        return []
    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
    audio = resample_poly(samples, 1, 3)
    segments, _ = model.transcribe(audio, language="pt", beam_size=3, vad_filter=True,
                                   condition_on_previous_text=False, temperature=0)
    return [s.text.strip() for s in segments if s.text.strip() and s.no_speech_prob < .65]


@app.function(image=image, cpu=(1,1.25), memory=(3072,4096), timeout=11700, max_containers=2,
              single_use_containers=True, retries=0, volumes={"/profile":profile.read_only()})
def attend(link: str):
    import queue
    import subprocess
    import time
    from faster_whisper import WhisperModel
    events = queue.SimpleQueue()
    pcm = bytearray()
    allowed = False
    monitor = None
    last_frame = None

    def audio(chunk):
        nonlocal last_frame
        if allowed and monitor is None:
            last_frame = time.monotonic()
            pcm.extend(chunk)

    bot = new_adapter(link, lambda event: events.put(event["message"]), audio)
    attach_profile(bot)
    model = WhisperModel("/small", device="cpu", compute_type="int8", cpu_threads=2)
    subprocess.run(["pulseaudio","--start","--exit-idle-time=-1"],check=True,
                   stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    msg = bot.Messages
    lines = []
    deadline = time.monotonic() + 360
    joined = False
    missing_since = None
    next_check = 0
    notified = False
    try:
        bot.init()
        while time.monotonic() < deadline:
            try:
                event = events.get(timeout=1)
            except queue.Empty:
                event = None
            if event == msg.BOT_JOINED_MEETING:
                print("admitted", flush=True)
                joined = True
                deadline = time.monotonic() + 10800
            elif event == msg.BOT_RECORDING_PERMISSION_GRANTED:
                allowed = True
                last_frame = time.monotonic()
            elif event == msg.READY_TO_SEND_CHAT_MESSAGE and not notified:
                bot.send_chat_message("A LaIA está transcrevendo a reunião com Whisper para a ata. Para interromper, remova LaIA Transcrição.", None)
                notified = True
            elif event == msg.LOGIN_REQUIRED:
                print("login_required", flush=True)
                return {"status":"login_required"}
            elif event in (msg.BOT_RECORDING_PERMISSION_DENIED, msg.REQUEST_TO_JOIN_DENIED):
                return {"status":"denied"}
            elif event in (msg.MEETING_ENDED, msg.ADAPTER_REQUESTED_BOT_LEAVE_MEETING):
                break
            elif event not in (None, msg.BOT_PUT_IN_WAITING_ROOM, msg.READY_TO_SHOW_BOT_IMAGE,
                               msg.READY_TO_SEND_CHAT_MESSAGE, msg.SAVE_SCREENSHOT_AND_MHTML_FILE):
                return {"status":"unavailable"}
            if joined:
                if time.monotonic() >= next_check:
                    next_check = time.monotonic() + 4
                    if in_call(bot.driver):
                        missing_since = None
                    elif missing_since is None:
                        missing_since = time.monotonic()
                    elif time.monotonic() - missing_since > 12:
                        break
                bot.check_auto_leave_conditions()
                if allowed and monitor is None and last_frame is not None and time.monotonic()-last_frame > 8:
                    monitor = monitor_output(pcm)
                if monitor is not None and monitor.poll() is not None:
                    return {"status":"unavailable"}
            if len(pcm) >= 96000 * 30:
                # Drain complete frames in order. Prefer splitting at a pause.
                import numpy as np
                frames = np.frombuffer(bytes(pcm[:96000*30]),dtype="<i2").reshape(-1,4800)
                cut = (240 + int(np.argmin(np.mean(np.abs(frames[240:].astype(float)),axis=1))) + 1) * 9600
                block = bytes(pcm[:cut])
                del pcm[:cut]
                lines.extend(decode(model,block))
    finally:
        allowed = False
        if monitor is not None and monitor.poll() is None:
            monitor.terminate()
        try:
            if joined:
                bot.leave()
        finally:
            bot.cleanup()
    lines.extend(decode(model,bytes(pcm)))
    if not joined or last_frame is None:
        return {"status":"unavailable"}
    return {"status":"done" if lines else "empty", "lines":lines}


@app.function(image=modal.Image.debian_slim(python_version="3.11").pip_install("fastapi[standard]"),
              timeout=30, max_containers=2)
@modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
def gateway(payload: dict):
    import re
    if payload == {"action":"health"}:
        return {"service":"laia-atas-v1"}
    link = payload.get("link","")
    if re.fullmatch(r"https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}",link):
        return {"id":attend.spawn(link).object_id}
    call = payload.get("id","")
    if re.fullmatch(r"fc-[A-Za-z0-9_-]{8,100}",call):
        try:
            return modal.FunctionCall.from_id(call).get(timeout=0)
        except TimeoutError:
            return {"status":"pending"}
    return {"status":"invalid"}
