import { useState, useEffect, useRef } from 'react';
import { API_URL } from '../../api/axios';
import { warpPerspective } from '../../utils/perspectiveHelper';
import useCardCamera from '../useCardCamera';
import useCardOcr from '../useCardOcr';

function revokePreview(url) {
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
}

export function useCardMedia({ activeCard, user, showNotification, t }) {
    const [src, setSrc] = useState(null);
    const [activeSide, setActiveSide] = useState(null);
    const [frontBlob, setFrontBlob] = useState(null);
    const [backBlob, setBackBlob] = useState(null);
    const [frontPreview, setFrontPreview] = useState(null);
    const [backPreview, setBackPreview] = useState(null);
    const [logoPreview, setLogoPreview] = useState(null);
    const [logoBlob, setLogoBlob] = useState(null);
    const [showLogoCrop, setShowLogoCrop] = useState(false);
    const objectUrls = useRef({});
    const cropSession = useRef(0);

    const ocr = useCardOcr({ user, showNotification, t });
    const { resetBoundary, resetOcr } = ocr;

    function replaceUrl(field, next, setter) {
        revokePreview(objectUrls.current[field]);
        objectUrls.current[field] = next;
        setter(next);
    }

    const beginCrop = (file, side) => {
        cropSession.current += 1;
        replaceUrl('source', URL.createObjectURL(file), setSrc);
        setActiveSide(side);
        resetBoundary();
        if (side === 'front') resetOcr();
        return ocr.detectAiBoundary(file);
    };
    const camera = useCardCamera({ onCapture: beginCrop });

    useEffect(() => {
        const urls = objectUrls.current;
        const invalidateCrop = () => {
            cropSession.current += 1;
            Object.values(urls).forEach(revokePreview);
            Object.keys(urls).forEach((key) => delete urls[key]);
        };

        setSrc(null);
        setActiveSide(null);
        setFrontBlob(null);
        setBackBlob(null);
        setLogoBlob(null);
        setShowLogoCrop(false);
        setFrontPreview(activeCard?.frontImageUrl ? `${API_URL}${activeCard.frontImageUrl}` : null);
        setBackPreview(activeCard?.backImageUrl ? `${API_URL}${activeCard.backImageUrl}` : null);
        setLogoPreview(activeCard?.logoUrl ? `${API_URL}${activeCard.logoUrl}` : null);
        resetBoundary();
        resetOcr();
        return invalidateCrop;
    }, [activeCard, user?.id, resetBoundary, resetOcr]);

    const onSelectFile = async (e, side) => {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = null;
        await beginCrop(file, side);
    };

    const handleCropComplete = (naturalPoints, image) => {
        const session = cropSession.current;
        const topWidth = Math.hypot(naturalPoints[1].x - naturalPoints[0].x, naturalPoints[1].y - naturalPoints[0].y);
        const bottomWidth = Math.hypot(
            naturalPoints[2].x - naturalPoints[3].x,
            naturalPoints[2].y - naturalPoints[3].y,
        );
        const leftHeight = Math.hypot(naturalPoints[3].x - naturalPoints[0].x, naturalPoints[3].y - naturalPoints[0].y);
        const rightHeight = Math.hypot(
            naturalPoints[2].x - naturalPoints[1].x,
            naturalPoints[2].y - naturalPoints[1].y,
        );

        const avgWidth = (topWidth + bottomWidth) / 2;
        const avgHeight = (leftHeight + rightHeight) / 2;
        const ratio = avgWidth / avgHeight;

        let width = 1000;
        let height = Math.round(1000 / ratio);
        let cardType = t('addCard.cardType.custom');

        if (Math.abs(ratio - 1.58) < 0.05) {
            height = 633;
            cardType = t('addCard.cardType.euCredit');
        } else if (Math.abs(ratio - 1.75) < 0.05) {
            height = 571;
            cardType = t('addCard.cardType.us');
        } else if (Math.abs(ratio - 1.0) < 0.1) {
            height = 1000;
            cardType = t('addCard.cardType.square');
        }

        const canvas = warpPerspective(image, naturalPoints, width, height);

        canvas.toBlob(
            (blob) => {
                if (!blob || session !== cropSession.current) return;

                const previewUrl = URL.createObjectURL(blob);

                if (activeSide === 'front') {
                    setFrontBlob(blob);
                    replaceUrl('front', previewUrl, setFrontPreview);
                    ocr.performOCR(blob);
                    showNotification(t('addCard.notify.cardDetected', { cardType }), 'info');
                } else {
                    setBackBlob(blob);
                    replaceUrl('back', previewUrl, setBackPreview);
                }

                replaceUrl('source', null, setSrc);
                setActiveSide(null);
            },
            'image/jpeg',
            0.7,
        );
    };

    const handleLogoCrop = (points, image) => {
        const session = cropSession.current;
        const canvas = warpPerspective(image, points, 400, 400);
        canvas.toBlob((blob) => {
            if (!blob || session !== cropSession.current) return;
            setLogoBlob(blob);
            replaceUrl('logo', URL.createObjectURL(blob), setLogoPreview);
            setShowLogoCrop(false);
        }, 'image/png');
    };

    const logoTempSrc = frontPreview;
    return {
        src,
        activeSide,
        frontPreview,
        backPreview,
        logoPreview,
        logoTempSrc,
        showLogoCrop,
        setShowLogoCrop,
        frontBlob,
        backBlob,
        logoBlob,
        onSelectFile,
        handleCropComplete,
        handleLogoCrop,
        camera,
        ocr,
    };
}
