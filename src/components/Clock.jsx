import { useState, useEffect } from 'react';

function format(now) {
  const h = now.getHours();
  const m = now.getMinutes().toString().padStart(2, '0');
  const ampm = h >= 12 ? 'pm' : 'am';
  return `${h % 12 || 12}:${m} ${ampm}`;
}

export default function Clock() {
  const [time, setTime] = useState(() => format(new Date()));

  useEffect(() => {
    let timer;

    /* Only minutes are displayed, so align to the next minute boundary
       instead of re-rendering 59 unnecessary times a minute. */
    function schedule() {
      const now = new Date();
      setTime(format(now));
      const msToNextMinute = 60000 - (now.getSeconds() * 1000 + now.getMilliseconds());
      timer = setTimeout(schedule, msToNextMinute + 50);
    }

    schedule();
    return () => clearTimeout(timer);
  }, []);

  return <div className="status-clock">{time}</div>;
}
