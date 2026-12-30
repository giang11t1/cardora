import Image from "next/image";
import "./reunion-thumbnail.css";

export function ReunionThumbnail() {
  return <div className="reunion-thumbnail" aria-hidden="true">
    <span className="reunion-thumbnail-note">Một mùa hè để nhớ</span>
    <p>Hẹn ngày</p><h3>trở về</h3>
    <div className="reunion-thumbnail-photo"><Image src="/images/reunion/courtyard.webp" alt="" fill sizes="(max-width: 700px) 90vw, 33vw" /></div>
    <span className="reunion-thumbnail-caption">Mái trường ấy · Chúng mình năm ấy</span>
    <span className="reunion-thumbnail-class">The Reunion</span>
  </div>;
}
