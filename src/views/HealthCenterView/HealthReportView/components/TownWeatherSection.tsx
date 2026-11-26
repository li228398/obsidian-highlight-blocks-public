import React from 'react';
import { RococoCard, RococoSectionTitle, RococoDivider } from './RococoCard';
import type { TownWeatherType } from '../modals/TownWeatherModal';

interface Props {
  weather: TownWeatherType;
  weatherEmoji: string;
  weatherDesc: string;
  weatherTip: string;
  temperature: number;
  temperatureDesc: string;
  windDesc: string;
  windLevel: number;
  forecast: Array<{ day: string; icon: string; temp: string; desc: string }>;
  onOpen: () => void;
  onViewExcellent: () => void;
  onViewHelp: () => void;
}

export const TownWeatherSection: React.FC<Props> = ({
  weather,
  weatherEmoji,
  weatherDesc,
  weatherTip,
  temperature,
  temperatureDesc,
  windDesc,
  windLevel,
  forecast,
  onOpen,
  onViewExcellent,
  onViewHelp,
}) => {
  const isRainOrWind = weather === 'rainy' || windLevel >= 3;
  const actionLabel = isRainOrWind ? '🤲 去帮帮待助居民' : '🌟 去看看优秀居民';

  return (
    <div style={{ marginBottom: '20px' }}>
      <RococoSectionTitle icon="🌤️" hint="小镇的集体情绪">
        小镇天气
      </RococoSectionTitle>
      <RococoCard
        ornament
        innerFrame={false}
        className="hb-town-weather-section"
        onClick={onOpen}
      >
        {/* Hero 天空区 */}
        <div className="hb-town-weather-sky" data-weather={weather}>
          {weather === 'rainy' && <div className="hb-town-weather-rain" aria-hidden="true" />}
          {weather === 'snowy' && <div className="hb-town-weather-snow" aria-hidden="true" />}
          <div className="hb-town-weather-sky-inner">
            <div className="hb-town-weather-emoji">{weatherEmoji}</div>
            <div className="hb-town-weather-name">{weatherDesc}</div>
            <div className="hb-town-weather-meta">{weatherTip}</div>
          </div>
        </div>

        <RococoDivider />

        {/* 物候条 */}
        <div className="hb-town-weather-metrics">
          <div className="hb-town-weather-metric">
            <span className="hb-town-weather-metric-ico">🌡️</span>
            <span className="hb-town-weather-metric-val">{temperature}°C</span>
            <span className="hb-town-weather-metric-sub">{temperatureDesc}</span>
          </div>
          <div className="hb-town-weather-metric">
            <span className="hb-town-weather-metric-ico">💨</span>
            <span className="hb-town-weather-metric-val">{windDesc}</span>
            <span className="hb-town-weather-metric-sub">{windLevel > 0 ? `${windLevel}级` : '无风'}</span>
          </div>
          <div className="hb-town-weather-metric">
            <span className="hb-town-weather-metric-ico">📅</span>
            <span className="hb-town-weather-metric-val">{forecast.length}天</span>
            <span className="hb-town-weather-metric-sub">预报</span>
          </div>
        </div>

        {/* 未来三天预报 */}
        <div className="hb-town-weather-forecast hb-town-weather-forecast--section">
          {forecast.map((d, i) => (
            <div key={i} className="hb-town-weather-fc-card">
              <div className="hb-town-weather-fc-day">{d.day}</div>
              <div className="hb-town-weather-fc-icon">{d.icon}</div>
              <div className="hb-town-weather-fc-temp">{d.temp}</div>
              <div className="hb-town-weather-fc-desc">{d.desc}</div>
            </div>
          ))}
        </div>

        {/* 行动闭环 */}
        <button
          className="hb-town-weather-action"
          onClick={(e) => {
            e.stopPropagation();
            isRainOrWind ? onViewHelp() : onViewExcellent();
          }}
        >
          {actionLabel} →
        </button>
      </RococoCard>
    </div>
  );
};
